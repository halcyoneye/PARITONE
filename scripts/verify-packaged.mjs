import { resolve } from 'node:path';
import { verifyPackagedIdentity } from './lib/build-identity.mjs';

try {
  if (process.argv.length !== 3) throw Error('Expected a win-unpacked directory');
  console.log(JSON.stringify(verifyPackagedIdentity(process.cwd(), resolve(process.argv[2])), null, 2));
} catch (error) {
  console.error('Packaged identity verification failed:', error.message);
  process.exitCode = 1;
}
