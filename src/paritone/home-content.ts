import { cardMaterial } from './card-material';
import { distillPreviewKey, type DistillCard, type DistillPreview } from './distill-source';
import { homeExamples } from './home-examples';
import { onProjectSummariesChange, pageProjects, type ProjectSummary } from './projects';

const examples: DistillCard[] = homeExamples.map(card => ({ ...card, kind: 'example', role: '示例摄影' }));
const projectTime = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const examplesStatus = '示例摄影 · 点击照片作为目标参考';
const emptyStatus = '暂无本机项目 · 展示示例摄影';
const failureStatus = '本机项目暂不可用 · 展示示例摄影';

type HomeProject = { summary: ProjectSummary; card: DistillCard };

async function samePreview(previous: Blob, next: Blob) {
  if (previous === next) return true;
  if (previous.size !== next.size || previous.type !== next.type) return false;
  const [left, right] = await Promise.all([previous.arrayBuffer(), next.arrayBuffer()]);
  const bytes = new Uint8Array(right);
  return new Uint8Array(left).every((value, index) => value === bytes[index]);
}

export function createHomeContent(publish: (cards: DistillCard[], status: string) => void, publishPreviews: (batch: DistillPreview[]) => void) {
  let projects = new Map<string, HomeProject>();
  let cards: DistillCard[] = [], status = '';
  const changedIds = new Set<string>(), removedIds = new Set<string>();
  let enabled = false, shown = false, disposed = false, cleared = false;
  let dirty = false, reading = false, retryOnEntry = false, revision = 0;
  let scheduled = 0, generation = 0;
  const samples = new Map<string, Promise<DistillPreview>>(), delivered = new Set<string>();
  const work = { reads: 0, previewRequests: 0, blobUrls: 0 };

  function release(url: string) {
    if (!url.startsWith('blob:')) return;
    work.blobUrls--;
    // The scan has detached its former image and queued material release first.
    void cardMaterial.then(() => URL.revokeObjectURL(url), () => URL.revokeObjectURL(url));
  }

  function publishCards(next: DistillCard[], message: string) {
    if (cards === next && status === message) return;
    if (cards !== next) generation++;
    cards = next;
    status = message;
    const keys = new Set(cards.map(card => distillPreviewKey(card.id, card.imageUrl)));
    for (const key of samples.keys()) if (!keys.has(key)) samples.delete(key);
    for (const key of delivered) if (!keys.has(key)) delivered.delete(key);
    publish(cards, status);
    schedule();
  }

  function commit(next: Map<string, HomeProject>, message: string) {
    const before = projects;
    projects = next;
    publishCards(next.size ? Array.from(next.values(), item => item.card) : examples, message);
    for (const [id, item] of before) {
      if (next.get(id)?.card.imageUrl !== item.card.imageUrl && item.summary.preview) release(item.card.imageUrl);
    }
  }

  function hasPreviewsToDeliver() {
    return cards.some(card => card.imageUrl && !delivered.has(distillPreviewKey(card.id, card.imageUrl)));
  }

  let samplingGeneration = -1;
  function sample() {
    const version = generation;
    if (samplingGeneration === version || !hasPreviewsToDeliver()) return;
    samplingGeneration = version;
    const pending = cards.filter(card => card.imageUrl && !delivered.has(distillPreviewKey(card.id, card.imageUrl))).map(card => {
      const url = card.imageUrl;
      const key = distillPreviewKey(card.id, url);
      let request = samples.get(key);
      if (!request) {
        work.previewRequests++;
        request = cardMaterial.then(m => m.describePreview(url)).then(
          preview => ({ id: card.id, url, preview }),
          () => ({ id: card.id, url, preview: null }),
        );
        samples.set(key, request);
      }
      return request;
    });
    void Promise.all(pending).then(batch => {
      if (disposed || version !== generation) return;
      for (const result of batch) delivered.add(distillPreviewKey(result.id, result.url));
      publishPreviews(batch);
    });
  }

  async function read() {
    if (reading || !dirty || !enabled || retryOnEntry) return;
    reading = true;
    const version = revision;
    const created: string[] = [];
    const current = () => !disposed && enabled && shown && version === revision;
    try {
      work.reads++;
      const { items } = await pageProjects(6, 0);
      if (!current()) return;
      const keepImage = await Promise.all(items.map(async summary => {
        const prior = projects.get(summary.id);
        if (!summary.preview || !prior?.summary.preview) return false;
        if (!cleared && !changedIds.has(summary.id) && summary.updatedAt === prior.summary.updatedAt) return true;
        return samePreview(prior.summary.preview, summary.preview);
      }));
      if (!current()) return;
      const next = new Map(items.map((summary, index) => {
        let imageUrl = summary.thumbnail ?? '';
        if (summary.preview) {
          if (keepImage[index]) imageUrl = projects.get(summary.id)!.card.imageUrl;
          else { imageUrl = URL.createObjectURL(summary.preview); created.push(imageUrl); work.blobUrls++; }
        }
        const card: DistillCard = { id: summary.id, kind: 'project', name: summary.name, imageUrl,
          role: summary.preview ? '保存的结果预览' : summary.thumbnail ? '项目缩略图' : '预览缺失', moment: projectTime.format(summary.updatedAt) };
        return [summary.id, { summary, card }] as const;
      }));
      commit(next, next.size ? '最近项目 · 点击打开继续创作' : emptyStatus);
      created.length = 0;
      dirty = cleared = false;
      changedIds.clear(); removedIds.clear();
    } catch (error) {
      if (current()) {
        console.warn('Could not read home projects', error);
        retryOnEntry = true;
        commit(new Map(), failureStatus);
      }
    } finally {
      for (const url of created) release(url);
      reading = false;
      schedule();
    }
  }

  function schedule() {
    if (!shown || disposed || scheduled) return;
    const needsRead = enabled && dirty && !reading && !retryOnEntry;
    if (!needsRead && (samplingGeneration === generation || !hasPreviewsToDeliver())) return;
    // Leave a rendering opportunity for the cached home before starting new work.
    scheduled = requestAnimationFrame(() => {
      scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        if (!shown || disposed) return;
        void read();
        sample();
      });
    });
  }

  const unsubscribe = onProjectSummariesChange(change => {
    if (!enabled) return;
    if (change.kind === 'cleared') { cleared = true; changedIds.clear(); removedIds.clear(); }
    else {
      if (projects.has(change.id)) changedIds.add(change.id);
      if (change.kind === 'removed' && projects.has(change.id)) removedIds.add(change.id);
      else if (change.kind === 'restored' || change.kind === 'saved') removedIds.delete(change.id);
    }
    revision++; dirty = true; retryOnEntry = false;
    schedule();
  });

  return {
    setProjectPhotos(value: boolean) {
      if (cards.length && enabled === value) return;
      enabled = value;
      revision++; dirty = value; retryOnEntry = false;
      if (!value) {
        changedIds.clear(); removedIds.clear(); cleared = false;
        commit(new Map(), examplesStatus);
      } else if (!cards.length) publishCards(examples, examplesStatus);
      schedule();
    },
    setShown(value: boolean) {
      if (shown === value) return;
      shown = value;
      if (!shown) { cancelAnimationFrame(scheduled); scheduled = 0; }
      else schedule();
    },
    enter() { retryOnEntry = false; schedule(); },
    canOpen(card: DistillCard) {
      return card.kind === 'example' || (enabled && !cleared && projects.has(card.id) && !removedIds.has(card.id));
    },
    snapshot: () => ({ ...work, dirty, reading, retryOnEntry }),
    destroy() {
      disposed = true;
      unsubscribe(); cancelAnimationFrame(scheduled);
      for (const item of projects.values()) if (item.summary.preview) release(item.card.imageUrl);
      projects.clear(); samples.clear(); delivered.clear();
    },
  };
}
