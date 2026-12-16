import {sample,SHOTS,WIDTH,HEIGHT,smooth} from './film-plan.mjs?v=9';
export async function prepareFilm(scene,base){
 await scene.readyPromise;
 if(!scene.roomAssetsReady||document.querySelector('dialog[open]'))throw Error('场景尚未就绪或有未关闭的详情');
 if(!globalThis.htmlToImage)await new Promise((resolve,reject)=>{const tag=document.createElement('script');tag.src=base+'/node_modules/html-to-image/dist/html-to-image.js';tag.onload=resolve;tag.onerror=()=>reject(Error('界面截图依赖未加载'));document.head.append(tag)});
 await document.fonts.ready;
 const originalBegin=scene.beginFilmCapture;
 const evidence=[],canvas=document.createElement('canvas');canvas.width=WIDTH;canvas.height=HEIGHT;
 const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('无法创建合成画布');
 let capture=null,closed=false,phase='',cached=null,previous=null,phaseStart=0;
 const frame=()=>new Promise(resolve=>{const ch=new MessageChannel();ch.port1.onmessage=()=>{ch.port1.close();ch.port2.close();resolve()};ch.port2.postMessage(0)});
 const wait=async selector=>{const begin=performance.now();while(performance.now()-begin<8000){const node=document.querySelector(selector);if(node&&node.getBoundingClientRect().width>0)return node;await new Promise(r=>setTimeout(r,20))}throw Error('界面未出现 '+selector)};
 const click=label=>{const button=document.querySelector('.memory-viewer[open] button[aria-label="'+label+'"]');if(!button||button.disabled)throw Error('不可操作的界面按钮 '+label);button.click()};
 const closeUI=async()=>{const node=document.querySelector('.memory-viewer[open]');if(node){click('关闭相册');await frame();await frame()}cached=previous=null;phase=''};
 const snapshot=async(label)=>{
  const node=await wait('.memory-viewer[open]');await frame();await frame();
  await Promise.all([...node.querySelectorAll('.keepsake-book img,.exam-image-viewport img')].map(img=>img.decode()));
  for(const animation of node.getAnimations({subtree:true})){const timing=animation.effect?.getComputedTiming();if(timing&&Number.isFinite(timing.endTime)&&timing.endTime<=500)try{animation.finish()}catch{}}
  const rect=node.getBoundingClientRect();
  const svg=await htmlToImage.toSvg(node,{filter:element=>!(element instanceof HTMLElement&&(element.hidden||element.classList.contains('turning-spread'))),pixelRatio:2,width:rect.width,height:rect.height,fontEmbedCSS:'',style:{position:'relative',inset:'auto',left:'0',top:'0',right:'auto',bottom:'auto',margin:'0',transform:'none',width:rect.width+'px',height:rect.height+'px',maxHeight:'none',maxWidth:'none',opacity:'1'}});
  const raster=new Image();raster.src=svg;await raster.decode();const image=document.createElement('canvas');image.width=Math.round(rect.width*2);image.height=Math.round(rect.height*2);image.getContext('2d').drawImage(raster,0,0,image.width,image.height);
  const data={pictures:[...node.querySelectorAll('.polaroid-photo img,.exam-image-viewport img')].map(i=>{const b=i.getBoundingClientRect();return {width:i.naturalWidth,height:i.naturalHeight,box:[b.width,b.height],opacity:getComputedStyle(i).opacity,display:getComputedStyle(i).display}}),label,stage:node.dataset.albumStage,detail:node.dataset.photoDetailOpen,spread:node.querySelector('.book-spread:not(.turning-spread)')?.dataset.spreadIndex,ids:[...node.querySelectorAll('.book-spread:not(.turning-spread) [data-memory-id]')].map(n=>n.dataset.memoryId),image:[image.width,image.height]};
  evidence.push(data);return {image,data};
 };
 scene.beginFilmCapture=function(w,h){
  if(capture)throw Error('只能创建一个影片捕获');capture=originalBegin.call(scene,w,h);
  capture.draw=function(time){const f=sample(time);this.access.apply(f,time);this.access.render();this.context.drawImage(this.access.renderer.domElement,0,0);return this.canvas};
  return capture;
 };
 const stateAt=f=>f.id==='table-album'?(f.local<1.2?'':f.local<2.2?'table-cover':'table-spread')
  :f.id==='photo-wall'?(f.local<1.2?'':f.local<2.7?'wall-spread':'wall-original'):'';
 async function transformFrame(source,info){
  if(closed)throw Error('影片合成已关闭');const f=sample(info.time),next=stateAt(f);
  if(next!==phase){
   previous=cached;phaseStart=info.time;
   if(!next){await closeUI()}
   else{
    if(next==='table-cover'){scene.host.dispatchEvent(new CustomEvent('album-open',{detail:'memory-1'}));await wait('.memory-viewer[open]')}
    else if(next==='table-spread')click('打开相册');
    else if(next==='wall-spread'){await closeUI();scene.host.dispatchEvent(new CustomEvent('memory-select',{detail:'memory-28'}));await wait('.memory-viewer[open]');await frame();await frame();click('下一页');await frame();await frame();click('上一页');await frame();await frame()}
    else if(next==='wall-original')click('放大第 28 张照片');
    cached=await snapshot(next);phase=next;
   }
  }
  ctx.globalAlpha=1;ctx.drawImage(source,0,0,WIDTH,HEIGHT);
  if(cached){
   const alpha=smooth((info.time-phaseStart)/.18);
   ctx.fillStyle='rgba(12,20,17,'+(.45*alpha)+')';ctx.fillRect(0,0,WIDTH,HEIGHT);
   const paint=(item,opacity)=>{const scale=Math.min(1680/item.image.width,790/item.image.height);const w=item.image.width*scale,h=item.image.height*scale;ctx.globalAlpha=opacity;ctx.drawImage(item.image,(WIDTH-w)/2,(HEIGHT-h)/2-35,w,h)};
   if(previous)paint(previous,1-alpha);paint(cached,alpha);ctx.globalAlpha=1;
  }
  const textAlpha=Math.min(smooth(f.local/.55),smooth((f.duration-f.local)/.55));
  ctx.globalAlpha=textAlpha;
  const shade=ctx.createLinearGradient(0,HEIGHT-210,0,HEIGHT);shade.addColorStop(0,'rgba(9,17,14,0)');shade.addColorStop(1,'rgba(9,17,14,.72)');ctx.fillStyle=shade;ctx.fillRect(0,HEIGHT-210,WIDTH,210);
  ctx.fillStyle='#d8c59b';ctx.font='500 18px PingFang SC, sans-serif';ctx.fillText('CHRISTMAS ATELIER',84,HEIGHT-146);
  ctx.fillStyle='#fff7e8';ctx.font='500 36px PingFang SC, sans-serif';ctx.fillText(f.title,84,HEIGHT-94);
  ctx.fillStyle='#e8dfcf';ctx.font='400 23px PingFang SC, sans-serif';ctx.fillText(f.line,84,HEIGHT-50);
  ctx.globalAlpha=1;
  if(f.fade>0){ctx.fillStyle='rgba(12,18,24,'+f.fade+')';ctx.fillRect(0,0,WIDTH,HEIGHT)}
  return canvas;
 }
 return {transformFrame,evidence,shots:SHOTS,
  async sampleFrame(time,name){if(!capture)scene.beginFilmCapture(WIDTH,HEIGHT);const source=capture.drawFrame(time);const image=await transformFrame(source,{time});const blob=await new Promise(r=>image.toBlob(r,'image/jpeg',.96));const response=await fetch(base+'/samples/'+name,{method:'POST',headers:{'Content-Type':'image/jpeg'},body:blob});if(!response.ok)throw Error('样片保存失败 '+response.status);return {time,name,bytes:blob.size,shot:sample(time).id}},
  async close(){if(closed)return;closed=true;try{await closeUI()}finally{try{capture?.close()}finally{scene.beginFilmCapture=originalBegin}}},
 };
}
