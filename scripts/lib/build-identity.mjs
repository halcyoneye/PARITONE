import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, normalize } from 'node:path';
import { createRequire } from 'node:module';

const manifestName = 'dist/build-identity.json';
const inputRoots = ['src', 'public', 'content', 'desktop', 'native'];
const inputFiles = ['index.html', 'guide.html', 'package.json', 'package-lock.json',
  'tsconfig.json', 'tsconfig.desktop.json', 'vite.config.ts', 'electron-builder.yml',
  'scripts/check-entry-budget.mjs','scripts/run-desktop.mjs','scripts/build-processing.mjs', 'scripts/build-raw.mjs', 'scripts/build-libraw.mjs', 'scripts/build-filmcraft.mjs', 'scripts/lib/pe-imports.mjs', 'scripts/pack-desktop.ps1',
  'scripts/build-with-identity.mjs', 'scripts/lib/build-identity.mjs', 'scripts/build-window-caption.mjs','scripts/verify-packaged.mjs','scripts/check-locked-install.mjs'];
const sha = data => createHash('sha256').update(data).digest('hex');
const nameOf = (root, file) => relative(root, file).replaceAll('\\', '/');

function walk(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, {withFileTypes:true}).flatMap(entry => {
    const file = join(directory,entry.name);
    assert.ok(!entry.isSymbolicLink(), `Build identity requires an explicit ordinary input: ${file}`);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
function fingerprint(root, files) {
  return files.map(file => ({path:nameOf(root,file),sha256:sha(readFileSync(file))}))
    .sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
function inputs(root) {
  assert.equal(JSON.parse(readFileSync(join(root,'package.json'),'utf8')).name,'paritone','Wrong project');
  assert.ok(existsSync(join(root,'src')) && existsSync(join(root,'index.html')), 'Missing PARITONE inputs');
  return fingerprint(root, [...inputRoots.flatMap(dir => walk(join(root,dir)))
    .filter(file=>!nameOf(root,file).startsWith('desktop/generated/')),
    ...inputFiles.map(file => join(root,file)).filter(existsSync)]);
}
function outputs(root) {
  assert.ok(existsSync(join(root,'dist/index.html')), 'Missing production build: run npm run build');
  return fingerprint(root,[...walk(join(root,'dist')), ...walk(join(root,'desktop/generated'))]
    .filter(file => nameOf(root,file)!==manifestName));
}
function head(root) {
  try { return execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim(); }
  catch { return null; }
}
function difference(expected,actual) {
  const old=new Map(expected.map(row=>[row.path,row.sha256]));
  const now=new Map(actual.map(row=>[row.path,row.sha256]));
  return [...new Set([...old.keys(),...now.keys()])].filter(file=>old.get(file)!==now.get(file));
}
export function captureBuildInputs(root) {
  root=realpathSync(root);
  return {sourceRoot:root,startedAt:new Date().toISOString(),sourceFiles:inputs(root)};
}
export function writeBuildIdentity(root, baseline) {
  root=realpathSync(root);
  assert.equal(baseline?.sourceRoot,root,'Capture inputs before starting the build');
  const sourceFiles=inputs(root), outputFiles=outputs(root);
  const duringBuild=difference(baseline.sourceFiles,sourceFiles);
  assert.equal(duringBuild.length,0,`Source changed during build; rebuild a stable snapshot:\n${duringBuild.join('\n')}`);
  const report={schemaVersion:1,startedAt:baseline.startedAt,createdAt:new Date().toISOString(),sourceRoot:root,
    gitHead:head(root),sourceSha256:sha(JSON.stringify(sourceFiles)),sourceFiles,outputFiles};
  writeFileSync(join(root,manifestName),JSON.stringify(report,null,2)+'\n');
  return report;
}
export function verifyBuildIdentity(root) {
  root=realpathSync(root);
  assert.ok(existsSync(join(root,manifestName)), 'Build provenance missing: run npm run build');
  const report=JSON.parse(readFileSync(join(root,manifestName),'utf8'));
  assert.equal(report.schemaVersion,1,'Unsupported build identity schema');
  assert.equal(report.sourceRoot,root,'This build belongs to another checkout: rebuild here');
  assert.equal(report.sourceSha256,sha(JSON.stringify(report.sourceFiles)),'Corrupt source manifest');
  const changedInputs=difference(report.sourceFiles,inputs(root));
  assert.equal(changedInputs.length,0,`Source changed since build:\n${changedInputs.join('\n')}`);
  const changedOutputs=difference(report.outputFiles,outputs(root));
  assert.equal(changedOutputs.length,0,`Build output changed or mixed:\n${changedOutputs.join('\n')}`);
  return report;
}
export function verifyPackagedIdentity(root, directory) {
  const report=verifyBuildIdentity(root);
  const asar=createRequire(import.meta.url)('@electron/asar');
  const archive=join(directory,'resources/app.asar');
  assert.ok(existsSync(join(directory,'PARITONE.exe')),'Pass the win-unpacked directory containing PARITONE.exe');
  assert.ok(existsSync(archive),'Missing packaged resources/app.asar');
  // Vite metadata is shipped too; validate it with the other runtime outputs.
  // Declaration files and the explicitly excluded demo video are not shipped.
  const expected=[...report.outputFiles,...report.sourceFiles.filter(row=>row.path.startsWith('desktop/'))]
    .filter(row=>!row.path.endsWith('.d.ts') && row.path!=='dist/fusion/paritone-home.mp4');
  expected.push({path:manifestName,sha256:sha(readFileSync(join(root,manifestName)))});
  for(const row of expected) {
    const bytes=row.path.startsWith('dist/native/') ? readFileSync(join(directory,'resources/native',row.path.slice('dist/native/'.length))) : asar.extractFile(archive,normalize(row.path));
    assert.equal(sha(bytes),row.sha256,`Stale package file: ${row.path}`);
  }
  const runtimeFiles=asar.listPackage(archive).map(path=>path.replaceAll('\\','/').replace(/^\//,''))
    .filter(path=>(path.startsWith('dist/')||path.startsWith('desktop/')) && !asar.statFile(archive,normalize(path)).files);
  const expectedNames=new Set(expected.map(row=>row.path));
  const nativeFiles=walk(join(directory,'resources/native')).map(file=>'dist/native/'+nameOf(join(directory,'resources/native'),file));
  assert.deepEqual(nativeFiles.filter(path=>!expectedNames.has(path)).sort(),[],'Unexpected native resources in package');
  assert.deepEqual(runtimeFiles.filter(path=>!expectedNames.has(path)).sort(),[],'Unexpected runtime files in package');
  const local=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  const packed=JSON.parse(asar.extractFile(archive,'package.json').toString());
  for(const field of ['name','version','main']) assert.equal(packed[field],local[field],`Package ${field} differs`);
  const runtimeCompared=verifyWindowsRuntime(root,directory);
  return {sourceSha256:report.sourceSha256,comparedFiles:expected.length,runtimeCompared,archiveSha256:sha(readFileSync(archive)),
    executableSha256:sha(readFileSync(join(directory,'PARITONE.exe')))};
}

// Use the clean installation selected by the lockfile, not the directory under test.
export function verifyWindowsRuntime(root,directory) {
  const lock=JSON.parse(readFileSync(join(root,'package-lock.json'),'utf8')).packages;
  const modules=join(root,'node_modules'),dist=join(modules,'electron/dist');
  const version=readFileSync(join(dist,'version'),'utf8').trim().replace(/^v/,'');
  assert.equal(version,lock['node_modules/electron'].version,'Electron runtime does not match lockfile');
  const checked=[];
  const compare=(src,dst)=>{
    assert.ok(existsSync(dst),`Missing runtime file: ${nameOf(directory,dst)}`);
    assert.equal(sha(readFileSync(dst)),sha(readFileSync(src)),`Changed runtime file: ${nameOf(directory,dst)}`);
    checked.push(nameOf(directory,dst));
  };
  for(const required of ['icudtl.dat','ffmpeg.dll','resources.pak','locales/en-US.pak','electron.exe'])
    assert.ok(existsSync(join(dist,required)),`Incomplete Electron distribution: ${required}`);
  for(const file of walk(dist)) {
    const rel=nameOf(dist,file);
    if(['electron.exe','resources/default_app.asar','version'].includes(rel))continue;
    compare(file,join(directory,rel==='LICENSE'?'LICENSE.electron.txt':rel));
  }
  // Branding edits PE resources; compare the machine type, then check the actual
  // Electron version when the final EXE boots in the release smoke test.
  const pe=readFileSync(join(directory,'PARITONE.exe'));
  const header=pe.readUInt32LE(0x3c);
  assert.equal(pe.toString('latin1',header,header+4),'PE\0\0','Invalid PARITONE.exe');
  assert.equal(pe.readUInt16LE(header+4),0x8664,'Expected Windows x64 executable');
  const unpacked=join(directory,'resources/app.asar.unpacked/node_modules');
  for(const pkg of ['sharp','@img/colour','@img/sharp-win32-x64']) {
    const base=join(modules,pkg),ref=JSON.parse(readFileSync(join(base,'package.json'),'utf8'));
    assert.equal(ref.version,lock['node_modules/'+pkg].version,`Unlocked ${pkg}`);
    const runtime=walk(base).filter(f=>{
      const rel=nameOf(base,f);
      return rel==='package.json'||(pkg==='sharp'? rel.startsWith('dist/') : true) && /\.(?:cjs|mjs|js|json|node|dll)$/.test(rel);
    });
    if(pkg.endsWith('win32-x64'))assert.ok(runtime.some(f=>f.endsWith('.node'))&&runtime.some(f=>f.endsWith('.dll')),'Incomplete native Sharp installation');
    for(const f of runtime){
      const rel=nameOf(base,f),dst=join(unpacked,pkg,rel);
      if(rel==='package.json'){
        const actual=JSON.parse(readFileSync(dst,'utf8'));
        for(const key of ['name','version','main','exports','type'])assert.deepEqual(actual[key],ref[key],`Invalid ${pkg} ${key}`);
        checked.push(nameOf(directory,dst));
      }else compare(f,dst);
    }
  }
  return checked.length;
}
