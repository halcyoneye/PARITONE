import { controlIcon } from "./control-icons";
/** Synchronized display only: uses existing preview URLs and never processes pixels. */
export function openPhotoCompare(parent: HTMLElement, figures: HTMLElement[], trigger: HTMLElement) {
  const dialog = document.createElement("dialog");
  dialog.className = "og-zoom-dialog";
  dialog.setAttribute("aria-label", "放大效果对照");
  dialog.innerHTML = `<header><h2>放大效果对照</h2><button type="button" data-z="close" aria-label="关闭放大对照">关闭</button></header><div class="og-zoom-tools"><button data-z="fit">适合窗口</button><button data-z="one">1:1</button><button data-glass-variant="icon" data-z="out" aria-label="缩小">${controlIcon("minus", true)}</button><button data-glass-variant="icon" data-z="in" aria-label="放大">${controlIcon("plus", true)}</button><button data-z="reset">复位</button><span role="status"></span></div><div class="og-zoom-pair"></div><div class="og-zoom-tools" aria-label="同步平移"><button data-glass-variant="icon" data-z="left" aria-label="向左平移">${controlIcon("left", true)}</button><button data-glass-variant="icon" data-z="up" aria-label="向上平移">${controlIcon("up", true)}</button><button data-glass-variant="icon" data-z="down" aria-label="向下平移">${controlIcon("down", true)}</button><button data-glass-variant="icon" data-z="right" aria-label="向右平移">${controlIcon("right", true)}</button></div><p>两图同步缩放与平移；方向按钮或方向键可平移。1:1 对应当前预览原始像素，未替换为完整分辨率文件。</p>`;
  const pair = dialog.querySelector<HTMLElement>(".og-zoom-pair")!;
  const ports: HTMLElement[] = [], surfaces: HTMLElement[] = [];
  for (const figure of figures) {
    const copy = document.createElement("figure");
    const caption = document.createElement("figcaption");
    caption.textContent = figure.querySelector("figcaption")?.textContent ?? "";
    const port = document.createElement("div"); port.className = "og-zoom-port"; port.tabIndex = 0;
    port.setAttribute("aria-label", caption.textContent + "，可滚动查看局部");
    const surface = document.createElement("div"); surface.className = "og-zoom-surface";
    figure.querySelectorAll("img").forEach(img=>surface.append(img.cloneNode(true)));
    if (figure.querySelector(".og-difference")) surface.classList.add("og-difference");
    port.append(surface); copy.append(caption,port);pair.append(copy);ports.push(port);surfaces.push(surface);
  }
  parent.append(dialog);dialog.showModal();
  let scale = 1, fit = 1, fitting = true, width = 1, height = 1, closed = false;
  const status = dialog.querySelector<HTMLElement>('[role="status"]')!;
  function resize() {
    const first=surfaces[0]?.querySelector("img");if(!first?.naturalWidth)return;
    width=first.naturalWidth;height=first.naturalHeight;
    fit=Math.min(...ports.map(p=>Math.min(p.clientWidth/width,p.clientHeight/height)));
    fit=Math.max(0.01,fit);
    if (fitting) scale = fit;
    draw();
  }
  function draw() {
    surfaces.forEach(s=>{s.style.width=width*scale+'px';s.style.height=height*scale+'px'});
    status.textContent=`${Math.round(scale*devicePixelRatio*100)}% · 同步对照`;
  }
  function pan(x:number,y:number) {ports[0].scrollBy(x,y)}
  let syncing=false;
  ports.forEach(port=>port.addEventListener('scroll',()=>{
    if(syncing)return;syncing=true;
    // Match image coordinates at each viewport's center, even when captions
    // or a resized window give the two viewports different dimensions.
    const surface=port.firstElementChild as HTMLElement;
    const x=(port.scrollLeft+port.clientWidth/2-surface.offsetLeft)/scale;
    const y=(port.scrollTop+port.clientHeight/2-surface.offsetTop)/scale;
    ports.filter(p=>p!==port).forEach(p=>{
      const other=p.firstElementChild as HTMLElement;
      p.scrollLeft=x*scale+other.offsetLeft-p.clientWidth/2;
      p.scrollTop=y*scale+other.offsetTop-p.clientHeight/2;
    });
    requestAnimationFrame(()=>{syncing=false});
  }));
  dialog.addEventListener('click',event=>{
    const action=(event.target as Element).closest<HTMLElement>('[data-z]')?.dataset.z;
    if(action==='close')dialog.close();
    else if(action==='fit'||action==='reset'){fitting=true;scale=fit;draw();ports.forEach(p=>p.scrollTo(0,0))}
    else if(action==='one'){fitting=false;scale=1/devicePixelRatio;draw()}
    else if(action==='in'||action==='out'){fitting=false;scale=Math.max(0.01,Math.min(32/devicePixelRatio,scale*(action==='in'?1.5:1/1.5)));draw()}
    else if(action==='left')pan(-80,0);else if(action==='right')pan(80,0);else if(action==='up')pan(0,-80);else if(action==='down')pan(0,80);
  });
  dialog.addEventListener('keydown',event=>{
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();pan(event.key==='ArrowLeft'?-80:event.key==='ArrowRight'?80:0,event.key==='ArrowUp'?-80:event.key==='ArrowDown'?80:0)}
    if(event.key==='Escape'){event.stopPropagation()}
  });
  const observer=new ResizeObserver(resize);ports.forEach(p=>observer.observe(p));
  void Promise.all([...dialog.querySelectorAll('img')].map(i=>i.decode().catch(()=>{}))).then(()=>{if(!closed)resize()});
  dialog.addEventListener('close',()=>{closed=true;observer.disconnect();dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true})},{once:true});
  dialog.querySelector<HTMLButtonElement>('[data-z="close"]')?.focus();
}
