import { analysis, render, fitResult } from "./image-processing.mjs";
import { processingIdentity } from "./processing-identity.mjs";
import { fitFilmCraft, filmCraftMeasurements } from "./filmcraft-fit.mjs";
import { FilmCraftFrameCache } from './filmcraft-cache.mjs';
import {rawJobAddon} from './raw-job.mjs';
if(process.argv[2])rawJobAddon().join(process.argv[2]);
const frames = new FilmCraftFrameCache();
const respond = (value) =>
  process.parentPort
    ? process.parentPort.postMessage(value)
    : process.send(value);
async function run(message, signal) {
  const start = performance.now();
  try {
    if (message.processorFingerprint && message.processorFingerprint !== (await processingIdentity()).fingerprint)
      throw new Error("图片处理实现已变，请重新创建任务");
    let value;
    if (message.action === "analysis") value = await analysis(message.input);
    else if (message.action === "render")
      value = await render(message.input, message.cube, {
        ...message.spec,
        onProgress: (progress) => respond({ progress }),
      });
    else if (message.action === "fit") {
      const source = await analysis(message.input, { withPreview: false }),
        reference = await analysis(message.reference, { withPreview: false });
      value = fitResult(source.pixels, reference.pixels, message.options);
    } else if (message.action === "filmcraft-fit") {
      if(!process.argv[2])throw Error('FilmCraft: 工作进程不属于受控进程组');
      signal.throwIfAborted();
      const source = await frames.frame(message.input, message.cacheInput, signal);
      const reference = await frames.frame(message.reference, message.cacheReference, signal);
      signal.throwIfAborted();
      const fitted = await fitFilmCraft(message.executable, source.pixels, reference.pixels, message.options, {
        signal,
        expectedFingerprint: message.componentFingerprint,
        cached: (role, bounds, create) => frames.linear(role === 'source' ? source.key : reference.key, bounds, create),
      });
      value = { cube: fitted.cube, parameters: { ...fitted.parameters, filmCraftMeasurements: filmCraftMeasurements(source.pixels, fitted.cube) }, engine: fitted.engine };
    } else throw new Error("未知图片任务");
    respond({
      ok: true,
      value: {
        ...value,
        processing: {
          elapsedMs: Math.round(performance.now() - start),
          peakRssBytes: Math.max(
            process.resourceUsage().maxRSS * 1024,
            process.memoryUsage().rss,
          ),
        },
      },
    });
  } catch (e) {
    respond({ ok: false, error: e.message });
  }
}
let job = null;
function receive(message) {
  if (message.action === "cancel") {
    job?.abort(new Error("任务已取消"));
    if(process.argv[2]){if(job)closing=true;else process.exit(0);}
  } else if (!job) {
    job = new AbortController();
    void run(message, job.signal).finally(() => { job = null;if(closing)process.exit(0); });
  }
}
let closing=false;
if (process.parentPort)
  process.parentPort.on("message", (e) => receive(e.data));
else process.on("message", receive);
