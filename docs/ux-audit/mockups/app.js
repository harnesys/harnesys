(()=>{
const params=new URLSearchParams(location.search), id=+params.get('case'), B=+params.get('v')
const rail=['Inbox','Threads','Issues','Feeds','Sources','Dashboards','Experiments','Workflows','Automations','Git','Terminal']
const glyphs=Object.keys(icons).slice(0,11)
const settings={'':['Account'],Organization:['Structure','Members','Escalation policies','Usage','Limits','Audit','General'],'Agent setup':['Skills','MCP','Mode presets','Memory','Content guard','Packages','Add-ons','Plugins','LSP','Toolchain','Browser'],Integrations:['Providers','Apps','Secrets'],Infrastructure:['Hosts','Execution'],Workspace:['Appearance','Chat','Editor','VCS','Notifications','Updates','Install app'],Support:['Support']}
const people=['Eli Cohen','Hana Sato','Ava Martin','Tomas Klein','Nadia Novak','Leo Silva','Mina Kim','Noah Johnson']
const regions=['France','Japan','Canada','Spain','India','Germany','Poland','Singapore']
const records=regions.flatMap(r=>['Weekly release readiness','Checkout conversion','Disputes and refunds','Incident review'].map(t=>'Payments · '+r+' / '+t))
const examples=['Approval for production rollout','Investigate checkout timeout','Payments backlog','Release notes','payments-web','Payments overview','Refund scoring','Payments / Refund escalation','Daily incident digest','fix/checkout-timeout','Local shell']
const $=s=>document.querySelector(s),esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon=k=>icons[k]||'',button=(action,label,k='',cls='',extra='')=>`<button data-do="${esc(action)}" class="${cls}" ${extra}>${icon(k)}${label}</button>`
const ib=(a,l,k)=>button(a,'',k,'icon',`title="${l}" aria-label="${l}"`)
const row=(a,l,k,active)=>button(a,l,k,'row',active?'aria-current="page"':'')
let section=cases[id][2],settingsOpen=section==='Members',page=id===3?'Workflows':section==='Workflows'?examples[7]:records[0]
let state=params.get('state'),query=id===5?'Japan':'',search=B&&id===1||id===5,archived=false,left=true,right=id===0,mode='Graph',dirty=false,width=240,iw=312,selected=0,group='Organization',setting='Members',node='Check refund',timer,origin
const mobile=()=>innerWidth<768,narrow=()=>innerWidth-width-iw<420,overlay=()=>mobile()||narrow()&&(B||left||innerWidth-iw<340),library=()=>page==='Workflows',workflow=()=>page===examples[7]
const canInspect=()=>workflow()||records.includes(page)
const symbol=()=>glyphs[rail.indexOf(section)]
const actions=['Mark all read','New chat','New board','New feed','Add source','New dashboard','New experiment','New workflow','New automation','View changes','New terminal']
function notify(text){statusBox.textContent=text;clearTimeout(timer);timer=setTimeout(()=>statusBox.textContent='',2600)}
const statusBox=$('#status')
function fallback(){
 if(state==='loading')return '<div role="status" aria-label="Loading">'+('<div class="skeleton"></div>').repeat(3)+'</div>'
 if(state==='error')return '<div class="centered">'+icon('CircleAlert')+'<h2>Could not load '+esc(section.toLowerCase())+'</h2><p>Server unavailable. Your filters are saved.</p>'+button('retry','Try again','RefreshCw','outline')+'</div>'
 if(state==='empty')return '<div class="centered">No '+esc(section.toLowerCase())+' yet<p>Start with your first item.</p>'+button('create',settingsOpen?'Invite member':actions[rail.indexOf(section)],'Plus','outline')+'</div>'
 return ''
}
function list(){
 const cached=id===5&&B&&state==='error'
 if(!cached&&fallback())return fallback()
 let rows=archived?['Payments · Japan / First pilot','Payments · Spain / Launch 2025']:section==='Dashboards'?records:section==='Workflows'?['Workflows',examples[7]]:[examples[rail.indexOf(section)]]
 rows=rows.filter(x=>x.toLowerCase().includes(query.toLowerCase()))
 let html=cached?'<div class="notice">Offline · Copy from 09:42 '+button('retry','Refresh','RefreshCw','outline')+'</div>':''
 if(!rows.length)return html+'<div class="centered">Nothing matches<br>'+button('clear','Clear search','X','outline')+'</div>'
 let last=''
 for(const name of rows){
   const parts=name.split(' / '),split=section==='Dashboards'&&parts.length>1
   if(split&&id===6&&B&&last!==parts[0]){last=parts[0];html+='<div class="group">'+esc(last)+'</div>'}
   const label=split?parts.slice(1).join(' / '):name
   html+=row('open:'+name,'<span class="grow"><span class="cut" title="'+esc(name)+'">'+esc(label)+'</span><small>'+esc(split&&!(id===6&&B)?parts[0]+' · ':'')+(section==='Dashboards'?'4 widgets':name==='Workflows'?'Library':'Updated 09:42')+'</small></span>',symbol(),name===page)
 }
 return html
}
function navItems(){
 return Object.entries(settings).map(([g,items])=>{
   const visible=items.filter(x=>x.toLowerCase().includes(query.toLowerCase()))
   if(!visible.length)return ''
   const collapse=B&&id===8&&g&&items.length>1
   return (g?(collapse?button('group:'+g,g,group===g?'ChevronDown':'ChevronRight','row'):'<div class="group">'+g+'</div>'):'')+
   (collapse&&group!==g?'':visible.map(x=>row('setting:'+x,x,x==='Members'?'UserRound':'Settings',setting===x)).join(''))
 }).join('')||button('clear','Clear search','X')
}
function side(){
 const close=mobile()?ib('left','Close navigation','X'):''
 if(settingsOpen)return '<div class="side"><aside class="panel settings"><div class="bar">'+button('desk','Back to desk','ArrowLeft')+'<span class="grow"></span>'+close+'</div>'+(id===8&&!B?'<div class="pad"><input id="query" aria-label="Find setting" placeholder="Find setting" value="'+esc(query)+'"></div>':'')+'<nav id="rows" class="scroll">'+navItems()+'</nav></aside></div>'
 const add=actions[rail.indexOf(section)],long=id===9&&B
 return '<div class="side"><nav class="rail" aria-label="Sections">'+rail.map((r,i)=>ib('section:'+r,r,glyphs[i]).replace('<button','<button aria-pressed="'+(section===r)+'"')).join('')+
 ib('all','Sections','Ellipsis')+'<span class="grow"></span>'+ib('settings','Settings','Settings')+'</nav>'+
 (left?'<aside class="panel" style="width:'+width+'px"><div class="bar"><b class="cut grow">'+section+'</b>'+(!(B&&id===1)?ib('search','Search','Search'):'')+(!long&&section!=='Inbox'&&section!=='Git'?ib('create',add,'Plus'):'')+ib('sideMenu','Section actions','Ellipsis')+close+'</div>'+
 (long?button('create',add,'Plus','outline pad'):'')+
 (search?'<div class="pad line"><input class="grow" id="query" aria-label="Search '+section+'" placeholder="Search '+section+'" value="'+esc(query)+'">'+ib('clear','Clear search','X')+'</div>':'')+
 '<div class="scroll" id="rows">'+list()+'</div><div class="foot">'+['List','Archived'].map((l,i)=>button('archive:'+i,l,i?'Archive':'List',archived===!!i?'active':'')).join('')+'</div></aside>':'')+'</div>'
}
function grip(which,value,max){
 if(id===7&&B)return ''
 return '<div role="separator" aria-orientation="vertical" aria-label="Resize '+which+'" title="← / → · Home / End" tabindex="0" data-grip="'+which+'" class="grip" aria-valuenow="'+value+'" aria-valuemin="'+(which==='sidebar'?192:260)+'" aria-valuemax="'+max+'"></div>'
}
const tabs=()=>[...new Set([records[0],'Workflows',examples[7],page])]
function inspectButton(){
 if(!canInspect())return id===3&&B?ib('why','Inspector unavailable','CircleAlert'):''
 return ib('right',right?'Hide inspector':'Show inspector','PanelRight').replace('<button','<button aria-pressed="'+right+'"')
}
function top(){
 return '<div class="top"><div class="org"><span class="avatar">E</span><span class="cut grow">E2E Org</span>'+ib('left','Toggle sidebar','PanelLeft')+'</div><div class="tabs">'+tabs().map(x=>button('open:'+x,'<span class="cut">'+esc(x)+'</span>',x==='Workflows'||x===examples[7]?'Workflow':'LayoutDashboard',x===page?'active':'')).join('')+'</div>'+ib('tabs','Open tabs','Ellipsis')+inspectButton()+'</div>'
}
function header(){
 const wf=workflow()||library(),modes=library()?['Definitions','Runs']:['Graph','Runs','Settings']
 const switcher=B&&id===2?button('modes',mode,'ChevronDown','outline'):modes.map(m=>button('mode:'+m,m,'',mode===m?'active':'')).join('')
 const lead=mobile()?ib('left','Toggle sidebar','PanelLeft'):''
 const title='<span class="cut grow">'+esc(page)+'<small>'+(workflow()?'v1 · '+(dirty?'Unsaved changes':'Saved'):library()?'1 definition':'Updated 09:42')+'</small></span>'
 return '<div class="tools">'+lead+(mobile()?button('tabs',title,'ChevronDown','grow'):icon(wf?'Workflow':'LayoutDashboard')+title)+
 (!wf?ib('widget','Add widget','Plus'):'')+ib('pageMenu','Page actions','Ellipsis')+(mobile()?inspectButton():'')+'</div>'+
 (wf?'<div class="line pad">'+switcher+'<span class="grow"></span>'+(workflow()?button('save','Save draft','',dirty?'primary':'outline',dirty?'':'disabled'):button('createFlow','New workflow','Plus','outline'))+'</div>':'')
}
const metrics=['Successful payments','Refund requests','Checkout conversion','Open incidents'],values=['98.42%','1,248','73.08%','8']
function content(){
 if(library())return '<div class="content">'+(mode==='Runs'?runs():row('open:'+examples[7],examples[7],'Workflow'))+'</div>'
 if(workflow()){
 if(mode!=='Graph')return '<div class="content">'+(mode==='Runs'?runs():'<h2>Workflow settings</h2><p>Version 1 · Draft</p>'+button('editNode','Edit step','Pencil','outline'))+'</div>'
 return '<div class="content graph">'+['Start',node,'End'].map((x,i)=>button(i===1?'editNode':'detail:'+x,esc(x),i===1?'Pencil':'Workflow','node')).join(' → ')+'</div>'
 }
 if(!records.includes(page))return '<div class="content"><h2>'+esc(page)+'</h2><p>Last activity · 09:42</p>'+button('detail:'+page,'Details','ChevronRight','outline')+'</div>'
 return '<div class="content"><div class="grid">'+metrics.map((x,i)=>button('metric:'+i,'<span class="cut">'+esc(x)+'</span><b>'+values[i]+'</b><small>Last 7 days</small><span class="chart">'+[26,40,44,31,53,60,35,48,54,69,67,72].map((h,j)=>'<i style="height:'+(h+(i*j%11))+'px"></i>').join('')+'</span>','','metric',selected===i&&right?'aria-pressed="true"':'')).join('')+'</div></div>'
}
function runs(){return ['09:42 · Completed','08:21 · Failed','07:02 · Completed'].map(x=>row('detail:'+x,x,'Clock')).join('')}
function inspector(){
 return '<aside class="panel inspector '+(overlay()?'overlay':'')+'" style="width:'+(mobile()?'100%':iw+'px')+'"><div class="bar"><b class="grow">Inspector</b>'+(id===7&&B&&!mobile()?ib('sizeR','Inspector width','Columns2'):'')+ib('right','Close inspector','X')+'</div><div class="content"><h2>'+esc(workflow()?node:metrics[selected])+'</h2><p>'+(workflow()?'Action · Refunds':'Widget · Last 7 days')+'</p>'+button(workflow()?'editNode':'widgetEdit','Edit name','Pencil','outline')+'</div></aside>'
}
function directory(){
 const rows=people.filter(x=>x.toLowerCase().includes(memberQuery.toLowerCase())).map(x=>button('member:'+x,'<strong>'+esc(x)+'</strong>'+(B&&mobile()?'':'<span>'+(x===people[0]?'Owner':'Member')+'</span>')+'<span>Active</span>'+icon('ChevronRight'),'','person')).join('')
 return rows||button('clearMember','No matches · Reset','X')
}
let memberQuery=''
function settingsPage(){
 const g=Object.keys(settings).find(k=>settings[k].includes(setting))
 return '<div class="tools">'+(mobile()?ib('left','Open settings navigation','Menu'):'')+esc(g)+' › '+setting+'</div><div class="content"><h2>'+setting+'</h2>'+
 (setting==='Members'?'<p>People and agents in this organization.</p><div class="line">'+button('create','Invite member','Plus','primary')+'<input id="memberQuery" placeholder="Search members" aria-label="Search members" value="'+esc(memberQuery)+'"></div><div id="people">'+(fallback()||directory())+'</div>':'<div class="box">'+(setting==='Execution'?'Default profile · Local':'Settings preview · '+setting)+'</div>')+'</div>'
}
function draw(target){
 if(left&&right&&!B&&narrow())left=false
 const drawer=mobile()&&left,over=right&&overlay(),pos=$('#rows')?.scrollTop||0
 shell.innerHTML=(!mobile()&&!settingsOpen?top():'')+'<div class="stage">'+(drawer||over?'<div class="shade" data-do="dismiss"></div>':'')+(!mobile()||left?side():'')+
 (!mobile()&&left&&!settingsOpen?grip('sidebar',width,512):'')+'<main class="center">'+(settingsOpen?settingsPage():header()+content())+'</main>'+
 (right?(!overlay()?grip('inspector',iw,560):'')+inspector():'')+'</div>'
 if($('#rows'))$('#rows').scrollTop=pos
 if(drawer||over){
 const floating=$(over?'.inspector':'.side')
 for(const e of shell.querySelectorAll('.top,.stage>*'))if(e!==floating&&!e.matches('.shade'))e.inert=true
 floating.setAttribute('role','dialog');floating.setAttribute('aria-label',over?'Inspector':'Navigation')
 }
 const focus=target&&$(target)||((drawer||over)&&$('.stage>:not([inert]):not(.shade) button'))
 if(focus)focus.focus({preventScroll:true})
 const active=$('.tabs .active');if(active)active.scrollIntoView({block:'nearest',inline:'nearest'})
}
function dialog(title,html,anchor){
 modal.className=anchor?'pop':''
 modal.innerHTML='<div class="bar"><b class="grow">'+esc(title)+'</b>'+ib('cancel','Close','X')+'</div>'+html
 modal.showModal()
 if(anchor){
 const r=anchor.getBoundingClientRect()
 modal.style.left=Math.max(4,Math.min(innerWidth-modal.offsetWidth-5,r.right-modal.offsetWidth))+'px'
 modal.style.top=Math.max(4,Math.min(innerHeight-modal.offsetHeight-5,r.bottom+4))+'px'
 }else modal.removeAttribute('style')
 ;(modal.querySelector('input')||modal.querySelector('.row')||modal.querySelector('button')).focus()
}
function menu(title,items,anchor){dialog(title,items.map(([a,l,k])=>row(a,l,k)).join(''),anchor)}
function edit(title,value,done){
 dialog(title,'<form><label>Name<input required maxlength="100" value="'+esc(value)+'"></label><div class="line">'+button('cancel','Cancel')+'<button class="primary">Save</button></div></form>')
 modal.querySelector('form').onsubmit=e=>{
 e.preventDefault();const x=e.target.querySelector('input')
 if(!x.value.trim()){x.focus();return}
 modal.close();done(x.value.trim());draw();notify('Saved locally')
 }
}
function openPage(x){
 page=x;mode=library()?'Definitions':'Graph';right=false;if(mobile())left=false
}
function showInspector(){
 right=!right
 if(right&&(mobile()||(!B&&narrow())))left=false
}
function setWidth(which,v){
 if(which==='sidebar')width=Math.max(192,Math.min(512,v))
 else iw=Math.max(260,Math.min(560,v))
 draw('[data-grip="'+which+'"]')
}
document.addEventListener('keydown',e=>{
 if(modal.open)return
 const g=e.target.dataset.grip
 if(g&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
 e.preventDefault()
 setWidth(g,e.key==='Home'?0:e.key==='End'?999:(g==='sidebar'?width:iw)+(e.key==='ArrowRight'?16:-16)*(g==='sidebar'?1:-1))
 }
 if(e.key==='Escape'){
 if(e.target.id==='query'&&query){query='';draw('#query')}
 else if(right){right=false;draw('[data-do="right"]')}
 else if(mobile()&&left){left=false;draw('[data-do="left"]')}
 else if(search){search=false;query='';draw('[data-do="search"]')}
 }
})
document.addEventListener('input',e=>{
 if(e.target.id==='query'){query=e.target.value;$('#rows').innerHTML=settingsOpen?navItems():list();$('#rows').scrollTop=0}
 if(e.target.id==='memberQuery'){memberQuery=e.target.value;$('#people').innerHTML=directory()}
})
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-do]')
 if(!el){if(e.target===modal)modal.close();return}
 const [action,...rest]=el.dataset.do.split(':'),x=rest.join(':')
 if(modal.open)modal.close()
 let focus
 if(id===5&&B&&state==='error'&&['create','rename','widget','widgetEdit','archive'].includes(action))return notify('Read-only copy · Refresh before editing')
 switch(action){
 case 'cancel':return
 case 'dismiss':if(right)right=false;else left=false;break
 case 'left':left=!left;if(left&&narrow())right=false;focus=left&&mobile()?'[aria-label="Close navigation"]':'[data-do="left"]';break
 case 'right':showInspector();focus=right?'.inspector [data-do="right"]':'[data-do="right"]';break
 case 'why':return dialog('Inspector unavailable','<p>Open a workflow to inspect its nodes.</p>'+row('open:'+examples[7],examples[7],'Workflow'))
 case 'section':if(narrow())right=false;section=x;left=true;query='';archived=false;search=false;state='full';break
 case 'all':return menu('Sections',rail.map((r,i)=>['section:'+r,r,glyphs[i]]),el)
 case 'tabs':return menu('Open tabs',tabs().map(t=>['open:'+t,esc(t)]),el)
 case 'open':openPage(x);break
 case 'archive':archived=!!+x;state='full';query='';break
 case 'search':search=true;focus='#query';break
 case 'clear':query='';focus='#query';break
 case 'clearMember':memberQuery='';focus='#memberQuery';break
 case 'setting':setting=x;query='';if(mobile())left=false;focus='[data-do="left"]';break
 case 'group':group=group===x?'':x;focus='[data-do="group:'+x+'"]';break
 case 'desk':case 'settings':settingsOpen=action==='settings';right=false;left=!mobile();query='';state='full';section='Dashboards';break
 case 'sideMenu':return menu(section,[['archive:'+(archived?0:1),archived?'List':'Archived','Archive'],...(id===7&&B?[['size','Sidebar width','Columns2']]:[]),['settings','Settings','Settings']],el)
 case 'size':case 'sizeR':return menu('Panel width',(action==='size'?[192,240,352]:[260,312,400]).map(v=>[(action==='size'?'w:':'i:')+v,v+' px']))
 case 'i':case 'w':return setWidth(action==='i'?'inspector':'sidebar',+x)
 case 'pageMenu':return menu('Page actions',workflow()?[['confirm:Publish','Publish'],['confirm:Run','Run']]:library()?[['detail:Import workflow','Import workflow']]:[['rename','Edit name','Pencil'],['detail:Dashboard settings','Dashboard settings','Settings']],el)
 case 'modes':return menu('View',['Graph','Runs','Settings'].map(m=>['mode:'+m,m]),el)
 case 'mode':mode=x;break
 case 'editNode':return edit('Edit step',node,v=>{node=v;dirty=true})
 case 'save':dirty=false;notify('Draft saved locally');break
 case 'confirm':return dialog(x+' workflow?','<p>Prototype only. No action will run.</p>'+button('cancel','Close','','outline'))
 case 'widget':return edit('Add widget','',v=>{metrics.push(v);values.push('0');selected=metrics.length-1;right=false;showInspector()})
 case 'widgetEdit':return edit('Edit widget',metrics[selected],v=>metrics[selected]=v)
 case 'metric':selected=+x;if(!right)showInspector();break
 case 'member':return dialog(x,'<p>'+(x===people[0]?'Owner':'Member')+' · Active</p><p>Payments / Operations</p>'+button('cancel','Done','','outline'))
 case 'detail':return dialog(x,'<p>Payments · Updated 09:42</p>'+button('cancel','Done','','outline'))
 case 'rename':return edit('Dashboard settings',page,v=>{const i=records.indexOf(page);if(i>=0)records[i]=v;page=v})
 case 'createFlow':case 'create':
 if(settingsOpen)return edit('Invite member · Preview','',v=>{people.unshift(v);state='full';memberQuery=''})
 return edit(action==='createFlow'?'New workflow':actions[rail.indexOf(section)],'',v=>{
 if(section==='Dashboards'&&action!=='createFlow')records.unshift(v)
 else examples[action==='createFlow'?7:rail.indexOf(section)]=v
 state='full';query='';archived=false;openPage(v)
 })
 case 'retry':state='loading';setTimeout(()=>{state='full';draw();notify('List refreshed')},900);break
 }
 draw(focus)
})
let wasMobile=mobile()
left=!mobile()
function fit(){
 if(wasMobile!==mobile()){left=!mobile();right=false;wasMobile=mobile()}
 if(state!=='full'&&!settingsOpen){left=true;right=false}
 else if(id===0){left=!mobile()&&(B||!narrow());right=true}
 else if(mobile()&&[1,5,6,8,9].includes(id))left=true
 if(id===7&&state==='full')right=innerWidth>=1100
 draw()
}
window.onresize=()=>{modal.close();fit()}
fit()
})()
