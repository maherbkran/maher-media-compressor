'use strict';
const $=id=>document.getElementById(id);
const icon=name=>`<svg class="ic" aria-hidden="true" focusable="false" viewBox="0 0 256 256"><use href="#ph-${name}"></use></svg>`;
const defaults={image:{quality:85,cap:0,width:1080,height:1920},video:{quality:80,cap:0,width:16384,height:16384,profile:"source"}};
const opts=structuredClone(defaults);
let state=null,native=null,queue=[],active=null,demos={},chosenKind='image',mode='compare',job=null,previewTimer=0,toastTimer=0,previewToken=0;
const itemMap=new Map();
let advancedDraft=null,advancedKind='image';
function updateDraftPresets(){for(const button of document.querySelectorAll('[data-cap]'))button.setAttribute('aria-pressed',Boolean(advancedDraft&&advancedDraft.cap===Number(button.dataset.cap)));}
function send(action,args={}){if(native)native.action(JSON.stringify({action,...args}));}
function setHidden(id,hidden){$(id).hidden=hidden;}
function notify(text){$('tip').textContent=text;setHidden('tip',false);clearTimeout(toastTimer);toastTimer=setTimeout(()=>setHidden('tip',true),4300);$('nativeStatus').textContent=text;}
function busy(){return Boolean(state&&(state.running||state.importing));}
function formatBytes(bytes){if(!Number.isFinite(bytes))return '—';const units=['B','KB','MB','GB','TB'];let i=0;while(bytes>=1024&&i<4){bytes/=1024;i++;}return (bytes>=100?Math.round(bytes):Number(bytes.toFixed(bytes<10?2:1)))+' '+units[i];}
function settings(){return {image_quality:opts.image.quality,image_max_mb:opts.image.cap,image_max_width:opts.image.width,image_max_height:opts.image.height,video_quality:opts.video.quality,video_max_mb:opts.video.cap,video_max_width:opts.video.width,video_max_height:opts.video.height,video_profile:opts.video.profile};}
function keyFor(kind){return JSON.stringify(opts[kind]);}
function displayItem(){return active;}
function resultMatches(item){const r=item?.result;if(!r)return false;if(!r.settings)return true;const cfg=opts[item.kind],p=item.kind+'_';return cfg.quality===r.settings[p+'quality']&&cfg.cap===r.settings[p+'max_mb']&&cfg.width===r.settings[p+'max_width']&&cfg.height===r.settings[p+'max_height']&&(item.kind!=='video'||cfg.profile===(r.settings.video_profile||'source'));}
function previewResult(item){return resultMatches(item)?item.result:(item?.preview?.key===keyFor(item.kind)?item.preview:null);}
function showDialog(id){const d=$(id);if(!d.open){d.showModal();d.scrollTop=0;}requestAnimationFrame(syncNativeVideo);}
function closeDialog(id){if($(id).open)$(id).close();requestAnimationFrame(syncNativeVideo);}
function showReturnControl(){if($('runDialog').open)return;pauseGames();if(job){setHidden('resumeJob',false);$('resumeJob').focus({preventScroll:true});}}
function setTheme(theme,save=true){document.documentElement.dataset.theme=theme;const dark=theme==='dark';$('themeIcon').innerHTML=icon(dark?'sun':'moon-stars');$('themeLabel').textContent=dark?'الوضع الفاتح':'الوضع الداكن';$('themeShort').textContent=dark?'فاتح':'داكن';$('themeBtn').setAttribute('aria-label',dark?'التبديل إلى الوضع الفاتح':'التبديل إلى الوضع الداكن');if(save)send('preference',{theme});}
function showSettings(){const cfg=opts[chosenKind],image=chosenKind==='image';$('kindImage').setAttribute('aria-pressed',image);$('kindVideo').setAttribute('aria-pressed',!image);
 setHidden('videoProfileField',image);$('videoProfile').value=opts.video.profile;$('profileNote').textContent=image?'JPEG · الشفافية بخلفية بيضاء · أول إطار للصور المتحركة.':opts.video.profile==='source'?'MP4 · الدقة ومعدل الإطارات كما في الأصل ضمن الأبعاد المختارة. HDR يتحول إلى SDR.':'MP4 أصغر · حتى 1920 بكسل · 30 إطاراً/ثانية. HDR يتحول إلى SDR.';
 const fields={A:{label:image?'جودة الصورة':'جودة الفيديو',min:1,max:100,step:1,val:cfg.quality,unit:'%',lo:'1%',hi:'100%'},B:{label:'الحجم المستهدف (اختياري)',min:0,max:Math.max(image?10:100,cfg.cap),step:.01,val:cfg.cap,unit:'MB',lo:'0 · بدون حد',hi:Math.max(image?10:100,cfg.cap)+' MB'}};
 for(const suffix of ['A','B']){const f=fields[suffix],r=$('range'+suffix),n=$('num'+suffix);$('label'+suffix).textContent=f.label;$('unit'+suffix).textContent=f.unit;$('min'+suffix).textContent=f.lo;$('max'+suffix).textContent=f.hi;
  r.min=f.min;r.max=f.max;r.step=f.step;r.value=f.val;n.min=f.min;n.max=suffix==='B'?1000:f.max;n.step=f.step;n.value=f.val;n.style.width=Math.max(3.1,String(n.value).length+.8)+'ch';n.setAttribute('aria-label','قيمة '+f.label);r.setAttribute('aria-valuetext',suffix==='B'&&f.val===0?'بدون حد حجم':f.val+' '+f.unit);
  const p=(f.val-f.min)/(f.max-f.min);$('rail'+suffix).style.setProperty('--v',100*p+'%');$('rail'+suffix).style.setProperty('--shift',(.5-p)*32+'px');
 }
}
function changeSetting(suffix,source){if(busy())return;const node=$(source+suffix);if(!node.value.trim()){showSettings();return;}let value=Number(node.value);if(!Number.isFinite(value)){showSettings();return;}
 value=Math.max(suffix==='A'?1:0,Math.min(suffix==='A'?100:1000,value));if(suffix==='B'&&value>0&&value<.01)value=.01;
 opts[chosenKind][suffix==='A'?'quality':'cap']=suffix==='A'?Math.round(value):Math.round(value*100)/100;
 showSettings();send('settings',{settings:settings()});refreshPreview(false);
}
function chooseKind(kind){if(busy())return;chosenKind=kind;active=queue.find(item=>item.id===active?.id&&item.kind===kind)||queue.find(item=>item.kind===kind)||null;mode=kind==='image'?'compare':'original';showSettings();renderQueue();selectNative();refreshPreview();}
function selectNative(){const item=displayItem();if(item)send('select',{id:item.id,kind:item.demo?item.kind:undefined});}
function selectItem(item){if(!item)return;active=item;chosenKind=item.kind;mode=item.kind==='image'?'compare':'original';showSettings();renderQueue();selectNative();refreshPreview();}
function updateSplit(){const value=$('compareRange').value;$('stage').style.setProperty('--split',value+'%');$('compareRange').setAttribute('aria-valuetext',value+' بالمئة من عرض الصورة بعد الضغط');}
function drawStage(){const item=displayItem();updateFileDetails(item);if(!item){for(const id of ['imageStack','resultLayer','previewVideo','nativeVideoControls','compareControl','compareTags','demoFlag','nativeOpenOriginal'])setHidden(id,true);$('stageNote').textContent='اختر ملفاً من القائمة لمعاينته';setHidden('stageNote',false);for(const id of ['originalBytes','resultBytes','savedPct'])$(id).textContent='—';requestAnimationFrame(syncNativeVideo);return;}const image=item.kind==='image',candidate=previewResult(item),result=candidate&&(candidate.url||candidate.thumb)?candidate:null;const stage=$('stage');stage.dataset.kind=item.kind;stage.dataset.demo=String(Boolean(item.demo));
 setHidden('demoFlag',!item.demo);$('originalBytes').textContent=formatBytes(item.size);$('resultBytes').textContent=formatBytes(result?.size);
 const saving=result?Math.round((1-result.size/item.size)*100):null;$('savedPct').textContent=saving===null?'—':Math.abs(saving)+'%';const saved=$('savedPct').closest('.readout');saved.classList.toggle('increase',saving<0);saved.querySelector('span').textContent=saving<0?'زيادة الحجم':'التوفير';saved.querySelector('.ic').style.transform=saving<0?'rotate(180deg)':'';
 const view=mode==='compare'&&(!image||!result)?'original':mode==='result'&&!result?'original':mode;stage.dataset.view=view;
 for(const [id,m] of [['modeCompare','compare'],['modeOriginal','original'],['modeResult','result']]){$(id).setAttribute('aria-pressed',view===m);$(id).disabled=(m==='compare'&&!image)||(m!=='original'&&!result);}
 setHidden('imageStack',!image);setHidden('previewVideo',true);setHidden('nativeVideoControls',image);setHidden('compareControl',!image||view!=='compare');setHidden('compareTags',!image||view!=='compare');setHidden('stageNote',true);setHidden('nativeOpenOriginal',true);
 $('resultLayer').hidden=!image;
 if(image){const video=$('previewVideo');if(video.hasAttribute('src')){video.pause();video.removeAttribute('src');video.load();}
  setHidden('origImg',!item.url);if(item.url){if($('origImg').getAttribute('src')!==item.url)$('origImg').src=item.url;}else{$('origImg').removeAttribute('src');$('stageNote').textContent=item.previewError?'تعذّرت المعاينة. يمكنك تجربة الضغط.':'جارٍ تجهيز المعاينة…';setHidden('stageNote',false);}
  $('origImg').alt=item.demo?'كثبان رملية، مثال تجريبي':item.name;
  if(result){const url=result.thumb||result.url;if(url&&$('outImg').getAttribute('src')!==url)$('outImg').src=url;}else $('outImg').removeAttribute('src');
 }else{setHidden('imageStack',false);$('resultLayer').hidden=true;
  const poster=item.poster||(item.demo?demos.image.url:'');setHidden('origImg',!poster);if(poster)$('origImg').src=poster;else $('origImg').removeAttribute('src');
  stage.dataset.view='original';if(!poster){$('stageNote').textContent='اضغط تشغيل لمعاينة الفيديو';setHidden('stageNote',false);}

 }
 requestAnimationFrame(syncNativeVideo);
}
function refreshPreview(immediate=true){clearTimeout(previewTimer);drawStage();const item=displayItem();if(!item||item.kind!=='image'||resultMatches(item)||item.preview?.key===keyFor('image')||busy())return;
 previewTimer=setTimeout(()=>send('preview',{id:item.id,kind:item.demo?'image':undefined,settings:settings(),key:keyFor('image')}),immediate?0:320);
}
const ROW_HEIGHT=84;
let virtualStart=-1;
function friendlyError(error){
 if(/moov atom|invalid data|corrupt|الملف فارغ/i.test(error))return 'الملف تالف أو غير مكتمل. جرّب نسخة سليمة ثم أعد المحاولة.';
 if(/permission|denied|space|مجلد الحفظ/i.test(error))return 'تعذّرت الكتابة. تأكد من المساحة وصلاحية مجلد الحفظ.';
 return error&&/^[\u0600-\u06ff]/.test(error)?error:'تعذّر تحويل هذا الملف. راجع تفاصيل الخطأ أو جرّب نسخة أخرى.';
}
function updateFileDetails(item){
 const box=$('fileDetails');box.replaceChildren();box.hidden=!item;if(!item)return;
 const wrapper=document.createElement('details');const heading=document.createElement('summary');heading.textContent='تفاصيل الملف: '+item.name;wrapper.append(heading);box.append(wrapper);
 const path=document.createElement('p');path.dir='auto';path.textContent=item.result?.path||((item.folder||'')+' / '+item.name);wrapper.append(path);
 if(item.error){const error=document.createElement('p');error.className='file-error';error.textContent=friendlyError(item.error);wrapper.append(error);const details=document.createElement('details');const summary=document.createElement('summary');summary.textContent='تفاصيل تقنية';const pre=document.createElement('pre');pre.textContent=item.error;details.append(summary,pre);wrapper.append(details);}
 else if(item.message){const note=document.createElement('p');note.textContent=item.message;wrapper.append(note);}
}
function renderQueue(force=true){
 const list=$('fileList'),oldScroll=list.scrollTop,focused=document.activeElement?.dataset?.item;
 const start=queue.length>200?Math.max(0,Math.floor(oldScroll/ROW_HEIGHT)-3):0;
 const end=queue.length>200?Math.min(queue.length,start+Math.ceil(list.clientHeight/ROW_HEIGHT)+7):queue.length;
 if(!force&&virtualStart===start)return;virtualStart=start;list.replaceChildren();$('queueCount').textContent=queue.length;
 list.closest('.queue').classList.toggle('has-files',queue.length>0);setHidden('queueEmpty',queue.length>0);
 $('removeBtn').disabled=busy()||!active||active.demo;$('clearBtn').disabled=busy()||!queue.length;$('reportBtn').disabled=busy()||!(state?.results);$('destinationBtn').disabled=busy();
 const failed=queue.filter(i=>['error','skipped','cancelled'].includes(i.status));$('retryFailed').disabled=busy()||!failed.length;
 if(start){const spacer=document.createElement('div');spacer.style.height=start*ROW_HEIGHT+'px';spacer.setAttribute('aria-hidden','true');list.append(spacer);}
 for(const item of queue.slice(start,end)){
  const row=document.createElement('div');row.className='file-row'+(item.status==='running'?' is-running':'');row.dataset.row=item.id;
  const btn=document.createElement('button');btn.className='file-pick';btn.dataset.item=item.id;btn.setAttribute('aria-pressed',item.id===active?.id);btn.onclick=()=>selectItem(item);
  const info=document.createElement('span');info.className='file-info';const name=document.createElement('bdi');name.dir='auto';name.textContent=item.name;name.title=item.name;
  const status=document.createElement('span');status.className='file-state'+(item.error?' error':'');status.textContent=({idle:'بانتظار التحويل',running:'جارٍ التحويل',compressed:'تم بنجاح',converted:'تم التحويل',error:'فشل التحويل',skipped:'تم التجاوز',cancelled:'متوقف'})[item.status]||'جاهز';
  const warning=!item.error&&item.result&&/تعذّر|أكبر من|HDR|الترجمة المصوّرة/.test(item.message||'');
  if(warning)status.textContent='تم مع تنبيه';
  if(item.result&&!resultMatches(item)&&item.status!=='running'&&!item.error)status.textContent='إعدادات جديدة';
  const top=document.createElement('span');top.className='file-top';top.append(name,status);info.append(top);
  const detail=document.createElement('small');detail.dir='auto';detail.textContent=item.error?friendlyError(item.error):warning?item.message:formatBytes(item.size)+(item.result?' ← '+formatBytes(item.result.size):'')+' · '+(item.kind==='video'?'MP4':'JPEG');detail.title=item.error||item.message||item.result?.path||item.folder||'';info.append(detail);
  const track=document.createElement('span');track.className='file-progress';const progress=document.createElement('progress');progress.max=100;progress.value=item.progress||0;progress.dataset.progress=item.id;progress.setAttribute('aria-label','تقدّم '+item.name);
  const percent=document.createElement('bdi');percent.dataset.percent=item.id;percent.textContent=Math.floor(item.progress||0)+'%';track.append(progress,percent);info.append(track);btn.append(info);
  const actions=document.createElement('span');actions.className='file-actions';
  if(item.result){const open=document.createElement('button');open.className='btn mini';open.textContent='فتح النتيجة';open.onclick=()=>send('openFile',{id:item.id,output:true});const folder=document.createElement('button');folder.className='btn mini';folder.textContent='مجلدها';folder.onclick=()=>send('openFolder',{id:item.id});actions.append(open,folder);}
  if(['error','skipped','cancelled'].includes(item.status)){const retry=document.createElement('button');retry.className='btn mini';retry.textContent='إعادة المحاولة';retry.disabled=busy();retry.onclick=()=>send('retry',{id:item.id,settings:settings()});actions.append(retry);}
  row.append(btn,actions);list.append(row);
 }
 if(end<queue.length){const spacer=document.createElement('div');spacer.style.height=(queue.length-end)*ROW_HEIGHT+'px';spacer.setAttribute('aria-hidden','true');list.append(spacer);}
 list.scrollTop=oldScroll;if(focused)list.querySelector(`[data-item="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
}
function followRunning(item){
 if(!$('followCurrent').checked||item.status!=='running')return;
 const index=queue.findIndex(i=>i.id===item.id),list=$('fileList');if(index<0)return;
 const top=index*ROW_HEIGHT;if(top<list.scrollTop||top+ROW_HEIGHT>list.scrollTop+list.clientHeight){list.scrollTop=top;renderQueue();}
}
function applyState(next){const selected=active?.id;state=next;queue=next.items;itemMap.clear();queue.forEach(i=>itemMap.set(i.id,i));demos=next.demos;
 active=itemMap.get(next.selected)||itemMap.get(selected)||null;if(active)chosenKind=active.kind;
 for(const kind of ['image','video']){const p=kind+'_';opts[kind]={quality:next.settings[p+'quality'],cap:next.settings[p+'max_mb'],width:next.settings[p+'max_width'],height:next.settings[p+'max_height'],...(kind==='video'?{profile:next.settings.video_profile||'source'}:{})};}
 job=next.job;setTheme(next.theme,false);document.documentElement.dataset.effects=next.effects?'on':'off';$('fxCheck').checked=!next.effects;
 $('nativeAutoOutput').checked=next.autoOutput;$('nativeDestination').textContent=next.destination||'بجانب كل أصل تلقائياً';$('destinationBtn').title=next.destination;$('queueDestination').textContent='الحفظ: '+(next.destination||'بجانب كل أصل');
 for(const id of ['addBtn','dropBtn','kindImage','kindVideo','rangeA','rangeB','numA','numB','advancedBtn','startBtn'])$(id).disabled=busy()||(id==='startBtn'&&!queue.length);
 $('dropBtn').querySelector('strong').textContent=next.importing?'جارٍ إضافة الملفات…':'اسحب ملفاتك إلى هنا';
 $('startBtn').querySelector('span').textContent=next.running?'جارٍ التحويل…':'تحويل الملفات';showSettings();renderQueue();drawStage();updateJobUI();
 if(!busy())refreshPreview();document.body.classList.remove('native-loading');window.nativeReady=true;
}
function receive(raw){const message=JSON.parse(raw);if(message.type==='state')applyState(message.state);
 else if(message.type==='added'){for(const item of message.items){if(!itemMap.has(item.id)){queue.push(item);itemMap.set(item.id,item);}}renderQueue();}
 else if(message.type==='item'){const item=message.item,old=itemMap.get(item.id);if(old){Object.assign(old,item);if(active?.id===item.id)active=old;}else if(item.demo)demos[item.kind]=item;
  renderQueue();followRunning(item);drawStage();}
 else if(message.type==='media'){mediaState=message;updateNativeControls();}
 else if(message.type==='progress'){job=message.job;if(message.id){const item=itemMap.get(message.id);if(item)item.progress=message.percent;const p=document.querySelector('[data-progress=\"'+CSS.escape(message.id)+'\"]');if(p)p.value=message.percent;const label=document.querySelector('[data-percent=\"'+CSS.escape(message.id)+'\"]');if(label)label.textContent=Math.floor(message.percent)+'%';}updateJobUI();}
 else if(message.type==='started'){setHidden('queueProgress',false);updateJobUI();}
 else if(message.type==='notice')notify(message.text);
}
function updateJobUI(){setHidden('queueProgress',!job);if(!job)return;const percent=Math.min(100,Math.max(0,Math.floor(job.percent)));$('jobPct').textContent=percent+'%';$('jobBar').value=percent;$('resumePct').textContent=percent+'%';$('resumeLabel').textContent='الألعاب';$('queueJobBar').value=percent;$('queueJobPct').textContent=percent+'%';$('queueJobName').textContent=job.running?(job.name||'جارٍ التحضير…'):job.stopped?'توقفت المعالجة':'انتهت المعالجة';$('queueJobSummary').textContent=`عولج ${job.finished} من ${job.total} · نجح ${job.outputs} · فشل ${job.failed??job.errors.length} · تم تجاوز ${job.skipped||0}`;$('queueStop').hidden=!job.running;
 $('runTitle').textContent=job.running?'تقدّم التحويل':job.stopped?'تم الإيقاف':job.errors.length?'اكتملت المعالجة':'اكتمل الضغط';$('jobCaption').textContent=job.running?(job.name||'جارٍ تحضير الملفات…'):job.outputs?'النتائج محفوظة وجاهزة للمعاينة':'لم تُحفظ نتائج لهذه الدفعة';$('jobCaption').dir=job.running&&job.name?'auto':'rtl';
 $('jobCount').textContent=$('queueJobSummary').textContent;setHidden('saveJob',job.running||!job.outputs);$('saveJob').querySelector('span').textContent='العودة إلى القائمة';setHidden('stopJob',!job.running);setHidden('jobErrors',!job.errors.length);$('jobErrors').textContent=job.errors.join(' / ');
 if(!$('runDialog').open)setHidden('resumeJob',false);
}
function openJob(){if(!job)return;setHidden('resumeJob',true);updateJobUI();showDialog('runDialog');resumeGames();}
function previewZoom(){if($('zoomDialog').open){closeDialog('zoomDialog');return;}$('zoomDialog').append($('previewPanel'));showDialog('zoomDialog');$('expandBtn').innerHTML=icon('arrows-in')+'<span>تصغير</span>';}
function openCloseDialog(){pauseGames();showDialog('nativeCloseDialog');}
function initializeDesktop(){
 $('queueRunControls').prepend($('startBtn'));$('retryFailed').onclick=()=>send('retry',{settings:settings()});$('queueStop').onclick=()=>send('stop');$('queueGames').onclick=openJob;$('queueExpand').onclick=()=>{const expanded=document.body.classList.toggle('queue-expanded');$('queueExpand').textContent=expanded?'إرجاع المعاينة':'توسيع القائمة';$('queueExpand').setAttribute('aria-pressed',expanded);requestAnimationFrame(()=>{renderQueue();syncNativeVideo();});};
 $('videoProfile').onchange=()=>{opts.video.profile=$('videoProfile').value;opts.video.width=opts.video.height=opts.video.profile==='compact'?1920:16384;showSettings();send('settings',{settings:settings()});renderQueue();};
 document.body.classList.add('native-loading');
 const openPick=()=>{if(!busy())showDialog('pickDialog');};$('addBtn').onclick=openPick;$('dropBtn').onclick=openPick;
 $('pickFiles').onclick=()=>{closeDialog('pickDialog');send('pickFiles');};$('pickFolder').onclick=()=>{closeDialog('pickDialog');send('pickFolder');};
 for(const button of document.querySelectorAll('[data-close]'))button.onclick=()=>closeDialog(button.dataset.close);
 $('authorLink').onclick=event=>{event.preventDefault();showDialog('aboutDialog');};$('helpBtn').onclick=()=>showDialog('helpDialog');
 for(const link of document.querySelectorAll('a[href="https://wa.me/971543386217"]'))link.onclick=event=>{event.preventDefault();send('contact');};
 $('themeBtn').onclick=()=>setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');$('fxCheck').onchange=()=>{document.documentElement.dataset.effects=$('fxCheck').checked?'off':'on';send('preference',{effects:!$('fxCheck').checked});};
 $('kindImage').onclick=()=>chooseKind('image');$('kindVideo').onclick=()=>chooseKind('video');
 for(const suffix of ['A','B']){ $('range'+suffix).oninput=()=>changeSetting(suffix,'range');$('num'+suffix).onchange=()=>changeSetting(suffix,'num');}
 $('advancedBtn').onclick=()=>{advancedKind=chosenKind;advancedDraft=structuredClone(opts[chosenKind]);updateDraftPresets();const cfg=advancedDraft;$('nativeWidth').value=cfg.width;$('nativeHeight').value=cfg.height;$('nativeSettingsTitle').textContent=chosenKind==='image'?'خيارات الصور':'خيارات الفيديو';$('nativeFormatNote').textContent=chosenKind==='image'?'JPEG دائماً · الشفافية بيضاء · أول إطار للصور المتحركة.':'MP4 دائماً · الأبعاد حدود قصوى؛ 16384 يحافظ على دقة الأصل المعتادة.';showDialog('nativeSettingsDialog');};
 $('nativeApply').onclick=()=>{const width=Number($('nativeWidth').value),height=Number($('nativeHeight').value);if(!Number.isInteger(width)||!Number.isInteger(height)||Math.min(width,height)<16||Math.max(width,height)>16384){notify('الأبعاد من 16 إلى 16384 بكسل.');return;}Object.assign(opts[advancedKind],advancedDraft,{width,height});showSettings();send('settings',{settings:settings()});closeDialog('nativeSettingsDialog');refreshPreview(false);};
 $('nativeReset').onclick=()=>{advancedDraft=structuredClone(defaults[advancedKind]);$('nativeWidth').value=advancedDraft.width;$('nativeHeight').value=advancedDraft.height;updateDraftPresets();};
 for(const button of document.querySelectorAll('[data-cap]'))button.onclick=()=>{if(advancedDraft)advancedDraft.cap=Number(button.dataset.cap);updateDraftPresets();};
 $('destinationBtn').onclick=()=>showDialog('destinationDialog');$('nativeAutoOutput').onchange=()=>send('destination',$('nativeAutoOutput').checked?{automatic:true}:{choose:true});$('nativeChooseDestination').onclick=()=>send('destination',{choose:true});$('reportBtn').onclick=()=>send('report');
 $('removeBtn').onclick=()=>{if(active)send('remove',{id:active.id});};$('clearBtn').onclick=()=>showDialog('clearDialog');$('confirmClear').onclick=()=>{closeDialog('clearDialog');send('clear');};
 for(const [id,m] of [['modeCompare','compare'],['modeOriginal','original'],['modeResult','result']])$(id).onclick=()=>{mode=m;drawStage();};$('compareRange').oninput=updateSplit;$('expandBtn').onclick=previewZoom;
 $('zoomDialog').addEventListener('close',()=>{$('previewSlot').append($('previewPanel'));$('expandBtn').innerHTML=icon('arrows-out')+'<span>توسيع</span>';$('expandBtn').focus();});
 $('previewVideo').onerror=drawStage;$('nativeOpenOriginal').onclick=()=>{const item=displayItem();if(item)send('openFile',{id:item.id});};
 $('startBtn').onclick=()=>{if(!busy()){if(document.activeElement===$('numA'))changeSetting('A','num');if(document.activeElement===$('numB'))changeSetting('B','num');}if(!busy())send('start',{settings:settings(),kind:chosenKind});else openJob();};$('stopJob').onclick=()=>send('stop');$('hideRun').onclick=()=>closeDialog('runDialog');$('resumeJob').onclick=openJob;$('saveJob').onclick=()=>{closeDialog('runDialog');$('fileList').focus();};
 $('runDialog').addEventListener('close',showReturnControl);$('nativeConfirmClose').onclick=()=>{closeDialog('nativeCloseDialog');send('closeAfterStop');};
 $('fileList').addEventListener('scroll',()=>renderQueue(false),{passive:true});new ResizeObserver(()=>renderQueue()).observe($('fileList'));
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseGames();else if($('runDialog').open)resumeGames();});window.addEventListener('blur',()=>pauseGames());
 document.addEventListener('keydown',event=>{if(event.ctrlKey&&event.key.toLowerCase()==='o'){event.preventDefault();openPick();}else if(event.ctrlKey&&event.key==='Enter'){event.preventDefault();if($('nativeSettingsDialog').open)$('nativeApply').click();else if(!document.querySelector('dialog[open]'))$('startBtn').click();}else if(event.key==='Delete'&&event.target.closest('.file-list')){event.preventDefault();$('removeBtn').click();}});
 bindGames();bindNativeControls();updateSplit();
 new QWebChannel(qt.webChannelTransport,channel=>{native=channel.objects.desktop;native.getState(raw=>{applyState(JSON.parse(raw));selectNative();});});
}

let mediaState={position:0,duration:0,playing:false,muted:false,error:''},seeking=false,lastMediaGeometry='';
function syncNativeVideo(){const item=displayItem();const dialog=[...document.querySelectorAll('dialog[open]')].some(d=>d.id!=='zoomDialog');
 const visible=item?.kind==='video'&&!dialog&&!document.hidden&&$('stage').getClientRects().length>0;const rect=$('stage').getBoundingClientRect();const output=mode==='result'&&Boolean(previewResult(item));
 const value={visible,id:item?.id,output,rect:{x:Math.round(rect.x+1),y:Math.round(rect.y+1),width:Math.round(rect.width-2),height:Math.round(rect.height-43)}};
 const encoded=JSON.stringify(value);if(encoded!==lastMediaGeometry){lastMediaGeometry=encoded;send('media',{command:'geometry',...value});}
}
function updateNativeControls(){const value=mediaState;$('nativePlay').innerHTML=icon(value.playing?'pause':'play')+'<span>'+(value.playing?'إيقاف مؤقت':'تشغيل')+'</span>';
 $('nativeMute').innerHTML=icon('music-note');$('nativeMute').setAttribute('aria-pressed',value.muted);$('nativeMute').title=value.muted?'تشغيل الصوت':'كتم الصوت';
 const seek=$('nativeSeek');seek.max=value.duration||1;if(!seeking)seek.value=value.position;const percent=value.duration?100*value.position/value.duration:0;$('nativeSeekRail').style.setProperty('--v',percent+'%');
 const stamp=ms=>{const sec=Math.floor(ms/1000);return Math.floor(sec/60).toString().padStart(2,'0')+':'+(sec%60).toString().padStart(2,'0');};$('nativeTime').textContent=stamp(value.position)+' / '+stamp(value.duration);
 if(!value.error&&(value.duration>0||value.playing))setHidden('stageNote',true);if(value.error&&displayItem()?.kind==='video'){$('stageNote').textContent=value.error;setHidden('stageNote',false);setHidden('nativeOpenOriginal',false);}
}
function bindNativeControls(){
 $('nativePlay').onclick=()=>{syncNativeVideo();send('media',{command:'play'});};$('nativeMute').onclick=()=>send('media',{command:'mute'});
 $('nativeSeek').onpointerdown=()=>seeking=true;$('nativeSeek').onchange=()=>{seeking=false;send('media',{command:'seek',position:Number($('nativeSeek').value)});};
 new ResizeObserver(()=>requestAnimationFrame(syncNativeVideo)).observe($('stage'));
 window.addEventListener('scroll',()=>requestAnimationFrame(syncNativeVideo),{passive:true});window.addEventListener('resize',()=>requestAnimationFrame(syncNativeVideo));
 for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('close',()=>requestAnimationFrame(syncNativeVideo));
}
