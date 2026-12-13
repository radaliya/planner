'use strict'
const $ = s => document.querySelector(s)
const key = 'planner.v1'
const names = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс']
const pad = n => String(n).padStart(2,'0')
const iso = d => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
const now = () => iso(new Date())
const local = d => new Date(d+'T12:00:00')
const day = d => (local(d).getDay()+6)%7
const next = (d,n) => {const a=local(d); a.setDate(a.getDate()+n); return iso(a)}
const week = () => Array.from({length:7},(_,i)=>next(now(),i))
const pretty = d => local(d).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'})
const valid = d => typeof d==='string' && iso(local(d))===d
const copy = o => JSON.parse(JSON.stringify(o))
const modal=$('dialog'), panel=$('#panel')
let today=now(), selected=today, state, locked=false
let snapshot
function read(raw){
 if(raw===null)return {version:1,items:[],seq:0,review:''}
 const s=JSON.parse(raw)
 if(!s || (s.weekImported!==undefined&&typeof s.weekImported!=='boolean') || s.version!==1 || !Number.isSafeInteger(s.seq) || !Array.isArray(s.items) ||
    new Set(s.items.map(t=>t.id)).size!==s.items.length ||
    !(s.review===''||valid(s.review)) || !s.items.every(t=>
      Number.isInteger(t.id)&&t.id>0&&t.id<=s.seq&&valid(t.date)&&t.title?.trim()&&
      ['title','note','start','end'].every(k=>typeof t[k]==='string')&&
      typeof t.done==='boolean'&&Array.isArray(t.days)&&t.days.every(n=>Number.isInteger(n)&&n>=0&&n<7)&&
      (!t.until||valid(t.until))&&t.mods&&typeof t.mods==='object'&&!Array.isArray(t.mods)&&
      Object.entries(t.mods).every(([d,m])=>valid(d)&&m&&typeof m==='object'&&(!m.date||valid(m.date))&&
      Object.keys(m).every(k=>['done','skip'].includes(k)?typeof m[k]==='boolean':['title','start','end','note','date'].includes(k)&&typeof m[k]==='string'))))
   throw Error('format')
 return s
}
const occurs=(t,d)=>d>=t.date&&(!t.until||d<t.until)&&t.days.includes(day(d))
function rows(d){
 const out=[]
 for(const t of state.items){
   if(!t.days.length){if(t.date===d)out.push({...t,origin:d});continue}
   // Исключения могут переносить вхождения из-за пределов видимой недели.
   for(const origin of new Set([d,...Object.keys(t.mods)])){
     const m=t.mods[origin]||{}
     if(occurs(t,origin)&&!m.skip&&(m.date||origin)===d)
       out.push({...t,...m,date:d,origin,done:!!m.done})
   }
 }
 return out.sort((a,b)=>a.done-b.done||(a.start||'99').localeCompare(b.start||'99')||a.id-b.id||a.origin.localeCompare(b.origin))
}
const overdue=()=>state.items.filter(t=>!t.days.length&&!t.done&&t.date<now()).sort((a,b)=>a.date.localeCompare(b.date))
function commit(change,dest=selected){
 if(locked)return false
 const draft=copy(state)
 change(draft)
 try{
   if(localStorage.getItem(key)!==snapshot){
     conflict()
     return false
   }
   const raw=JSON.stringify(draft)
   localStorage.setItem(key,raw)
   snapshot=raw
 }
 catch{
   $(modal.open?'#error':'#alert').textContent='Не удалось сохранить изменения. Проверьте доступ к хранилищу браузера.'
   return false
 }
 state=draft
 $('#alert').textContent=''
 if(modal.open)modal.close()
 selected=dest
 refresh()
 return true
}
function element(parent,tag,text,cls){
 const el=document.createElement(tag)
 if(text!=null)el.textContent=text
 if(cls)el.className=cls
 parent.append(el)
 return el
}
function button(parent,text,action,cls){
 const b=element(parent,'button',text,cls)
 b.type='button'; b.onclick=action
 return b
}
function check(parent,text,checked=false){
 const l=element(parent,'label',null,'check')
 const c=element(l,'input'); c.type='checkbox'; c.checked=checked
 if(text)element(l,'span',text)
 return c
}
function choose(d){selected=d;render();window.scrollTo(0,0)}
function render(){
 const nav=$('nav'),list=$('#list'),tasks=rows(selected)
 nav.replaceChildren();list.replaceChildren()
 for(const d of week()){
   const b=button(nav,'',()=>choose(d))
   element(b,'small',names[day(d)])
   b.append(String(local(d).getDate()))
   b.setAttribute('aria-pressed',String(selected===d))
   b.setAttribute('aria-label',(d===today?'Сегодня, ':'')+pretty(d))
   if(d===today)b.setAttribute('aria-current','date')
 }
 const name=local(selected).toLocaleDateString('ru-RU',{weekday:'long'})
 $('h1').textContent=selected===today?'Сегодня':name[0].toUpperCase()+name.slice(1)
 $('#date').textContent=pretty(selected)
 $('#score').textContent='Выполнено '+tasks.filter(x=>x.done).length+' из '+tasks.length
 document.dispatchEvent(new Event('planner-date'))
 const n=overdue().length
 $('#late').hidden=!n;$('#late').textContent='Просроченные ('+n+')'
 if(!tasks.length){
   const empty=element(list,'div',null,'empty')
   element(empty,'strong','На этот день дел пока нет')
   empty.append('Добавьте первое дело кнопкой внизу')
 }
 for(const r of tasks){
   const row=element(list,'div',null,'row')
   const c=check(row,'',r.done)
   c.setAttribute('aria-label','Выполнено — '+r.title)
   c.onchange=()=>{
     if(!commit(s=>{
       const t=s.items.find(t=>t.id===r.id)
       if(t.days.length)(t.mods[r.origin]??={}).done=c.checked
       else t.done=c.checked
     })) c.checked=r.done
   }
   const b=button(row,'',()=>openTask(r))
   const meta=[r.start+(r.end?'–'+r.end:''),r.days.length?'Повтор':''].filter(Boolean).join(' · ')
   if(meta)element(b,'small',meta)
   if(r.done)element(b,'s',r.title);else b.append(r.title)
   if(r.note)element(b,'span',r.note)
 }
}
function popup(title){
 panel.replaceChildren();$('#error').textContent=''
 element(panel,'h2',title).id='heading'
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
 modal.oncancel=null
}
function dismissEditor(){modal.close();refresh()}
function ask(title,info,action,back){
 popup(title)
 element(panel,'p',info)
 button(panel,'Подтвердить',action,'danger')
 button(panel,'Отмена',back).focus()
 modal.oncancel=e=>{e.preventDefault();back()}
}
function review(auto){
 const debts=overdue()
 if(!debts.length)return
 popup('Что перенести на сегодня?')
 const boxes=debts.map(t=>{
   const box=check(panel,pretty(t.date)+' · '+t.title)
   if(!auto){
     const bar=element(panel,'div',null,'bar')
     button(bar,'Завершить',()=>commit(s=>s.items.find(x=>x.id===t.id).done=true))
     button(bar,'Удалить',()=>ask('Удалить дело?',pretty(t.date)+' · '+t.title,()=>commit(s=>s.items=s.items.filter(x=>x.id!==t.id)),()=>review(false)),'danger')
   }
   box.onchange=update
   return box
 })
 const move=button(panel,'',()=>commit(s=>{
   boxes.forEach((c,i)=>{if(c.checked)s.items.find(x=>x.id===debts[i].id).date=now()})
   s.review=now()
 },now()),'primary')
 function update(){
   const n=boxes.filter(c=>c.checked).length
   move.disabled=!n;move.textContent='Перенести на сегодня ('+n+')'
 }
 update()
 const skip=()=>commit(s=>s.review=now())
 button(panel,'Пропустить',skip)
 modal.oncancel=e=>{e.preventDefault();skip()}
}
function refresh(){
 if(locked||modal.open)return
 if(today!==now())today=selected=now()
 render()
 if(state.review!==today&&overdue().length)review(true)
}
function openTask(r){
 if(!r.days.length)return editor(r)
 popup('Изменить повтор')
 element(panel,'p',r.title+' · исходная дата '+pretty(r.origin))
 button(panel,'Только этот день',()=>editor(r,'one'),'primary')
 if(r.origin>=now())button(panel,'С этого дня и далее',()=>editor(r,'all'))
 button(panel,'Отмена',dismissEditor)
}
function applyEdit(s,r,mode,values,days,date){
 const t=s.items.find(x=>x.id===r?.id)
 if(mode==='one'){
   const m=t.mods[r.origin]??={}
   for(const k of Object.keys(values)){
     if(values[k]===t[k])delete m[k];else m[k]=values[k]
   }
   m.date=date
   return
 }
 const fresh={...values,date,days,mods:{},done:false}
 if(mode==='all'){
   if(t.until)fresh.until=t.until
   t.until=r.origin
   for(const [d,m] of Object.entries(t.mods)){
     if(d<date)continue
     if(occurs(fresh,d))fresh.mods[d]=m
     delete t.mods[d]
   }
   if(!days.length)fresh.done=r.done
   if(t.date===date)s.items=s.items.filter(x=>x!==t)
 }else if(t){
   if(days.length)fresh.mods[date]={done:r.done}
   else fresh.done=r.done
   Object.assign(t,fresh);return
 }
 s.items.push({...fresh,id:++s.seq})
}
function editor(r,mode){
 const all=mode==='all',one=mode==='one'
 const base=all?state.items.find(t=>t.id===r.id):r
 const date=all?r.origin:r?.date||selected
 popup(r?'Изменить дело':'Новое дело')
 const f=element(panel,'form')
 f.innerHTML='<label>Название<input name="title" maxlength="160" required placeholder="Что нужно сделать?"></label><label>Дата<select name="date"></select></label><div class="bar"><label>Начало<input type="time" name="start"></label><label>Окончание<input type="time" name="end"></label></div><label>Заметка<textarea name="note" maxlength="4000" rows="2"></textarea></label><label>Повторение<select name="repeat"><option>Нет</option><option>Каждый день</option><option>По дням недели</option></select></label><div id="days"></div><small id="hint"></small><button class="primary">Сохранить</button>'
 const field=k=>f.elements.namedItem(k)
 const keys=['title','start','end','note']
 for(const k of keys)field(k).value=base?.[k]||''
 const dates=field('date'),repeat=field('repeat')
 for(const d of week())dates.add(new Option(names[day(d)]+', '+pretty(d),d))
 dates.value=date;dates.disabled=all
 repeat.selectedIndex=base?.days.length===7?1:base?.days.length?2:0
 repeat.disabled=one
 const checks=names.map((n,i)=>check($('#days'),n,base?.days.includes(i)??i===day(date)))
 const days=()=>names.map((_,i)=>i).filter(i=>repeat.selectedIndex===1||repeat.selectedIndex===2&&checks[i].checked)
 function preview(){
   $('#days').hidden=repeat.selectedIndex!==2
   if(!dates.value)return
   let d
   if(days().length)for(let i=0;i<7;i++){
     const a=next(dates.value,i)
     if(days().includes(day(a))){d=a;break}
   }
   $('#hint').textContent=one?'Меняется только это вхождение':d?'Первая дата — '+pretty(d):''
 }
 f.onchange=preview;preview()
 const restore=()=>{
   popup(r?'Изменить дело':'Новое дело')
   panel.append(f);actions()
 }
 function actions(){
   button(panel,'Отмена',dismissEditor)
   if(r)button(panel,'Удалить',()=>ask(all?'Удалить с этой даты и далее?':one?'Удалить только этот повтор?':'Удалить дело?',
     r.title+' · '+pretty(date)+(all?' Все последующие изменения и отметки этой серии будут удалены.':''),
     ()=>commit(s=>{
       const t=s.items.find(x=>x.id===r.id)
       if(one)t.mods[r.origin]={skip:true}
       else if(all){
         t.until=r.origin
         for(const d in t.mods)if(d>=r.origin)delete t.mods[d]
       }else s.items=s.items.filter(x=>x!==t)
     }),restore),'danger')
 }
 actions()
 f.onsubmit=e=>{
   e.preventDefault()
   const v=Object.fromEntries(keys.map(k=>[k,field(k).value]))
   v.title=v.title.trim()
   const d=dates.value,ds=days()
   function fail(k,msg){
     field(k).focus()
     $('#error').textContent=msg;$('#error').scrollIntoView({block:'nearest'})
   }
   if(v.title.length>160)return fail('title','Сократите название до 160 символов.')
   if(v.note.length>4000)return fail('note','Сократите заметку до 4000 символов.')
   if(!v.title)return fail('title','Введите название дела.')
   if(!week().includes(d)){
     if(all)return fail('title','Дата начала серии прошла. Закройте форму и выберите новый день.')
     dates.replaceChildren(...week().map(a=>new Option(pretty(a),a)))
     return fail('date','День изменился. Выберите дату заново.')
   }
   if(v.end&&(!v.start||v.end<=v.start))return fail('end','Укажите начало и более позднее окончание в тот же день.')
   if(repeat.selectedIndex&&!ds.length)return fail('repeat','Выберите дни недели.')
   if(r&&!mode&&ds.length&&!ds.includes(day(d)))return fail('repeat','Включите день выбранной даты в расписание.')
   const save=()=>commit(s=>applyEdit(s,r,mode,v,ds,d),d)
   if(all&&Object.keys(base.mods).some(a=>a>=d&&!ds.includes(day(a))))
     ask('Изменить расписание?','Отметки и изменения для исключённых дат будут потеряны.',save,restore)
   else save()
 }
 field('title').focus()
}

function conflict(){
 const box=$(modal.open?'#error':'#alert')
 box.textContent='Данные изменились в другой вкладке. Скопируйте несохранённый текст и обновите страницу. '
 button(box,'Обновить страницу',()=>location.reload())
}
function importWeek(s){
 if(s.weekImported)return
 const slots=[[13,'','','Полить цветы'],[13,'','','Составить список покупок'],[17,'','','Разобрать бумаги']
 ]
 for(const [n,start,end,title] of slots){
   const date='2026-12-'+n
   if(rows(date).some(r=>r.title===title&&r.start===start&&r.end===end))continue
   applyEdit(s,null,null,{title,start,end,note:''},[],date)
 }
 s.weekImported=true
}
function validateBackup(raw){
 if(!raw.trim().startsWith('{'))throw Error()
 const data=read(raw)
 const time=v=>v===''||/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v)
 for(const t of data.items){
   for(const fields of [t,...Object.values(t.mods)]){
     const x={...t,...fields}
     if(!x.title.trim()||!valid(x.date)||!time(x.start)||!time(x.end)||
        (x.end&&(!x.start||x.end<=x.start)))throw Error()
   }
 }
 return data
}
function backupMenu(){
 popup('Резервные копии')
 element(panel,'p','Файл содержит все дела и заметки без шифрования. Храните его в личной папке.')
 button(panel,'Скачать копию',()=>{
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([JSON.stringify(state)],{type:'application/json'}))
   a.download='planner-'+now()+'.json'
   document.body.append(a);a.click();a.remove()
   setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 },'primary')
 const label=element(panel,'label','Восстановить из файла JSON')
 const file=element(label,'input')
 file.type='file';file.accept='.json,application/json'
 file.onchange=async()=>{
   const source=file.files[0]
   if(!source)return
   file.value=''
   try{
     if(source.size>32*1024*1024)throw Error()
     const data=validateBackup(await source.text())
     if(!file.isConnected||!modal.open)return
     data.weekImported=true
     ask('Заменить текущие дела?', 'Записей в копии — '+data.items.length+'. Текущие дела и повторы будут заменены. Сначала скачайте их копию.',()=>{
       commit(s=>{
         for(const k of Object.keys(s))delete s[k]
         for(const k of ['version','items','seq','review','weekImported'])s[k]=data[k]
       },now())
     },backupMenu)
   }catch{
     if(file.isConnected)$('#error').textContent='Не удалось прочитать копию. Выберите корректный файл планировщика до 32 МБ.'
   }
 }
 button(panel,'Закрыть',dismissEditor)
}
try{
 snapshot=localStorage.getItem(key)
 state=read(snapshot)
 $('#alert').textContent=''
 $('#backup').onclick=backupMenu
 window.addEventListener('storage',e=>{
   if(e.key===key||e.key===null)conflict()
 })
 $('#add').onclick=()=>editor()
 $('#home').onclick=()=>choose(now())
 $('#late').onclick=()=>review(false)
 if(state.weekImported||!commit(importWeek))refresh()
 window.addEventListener('pageshow',refresh)
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
 setInterval(()=>{if(today!==now())refresh()},15000)
 modal.addEventListener('close',()=>{if(document.activeElement===document.body)$('h1').focus({preventScroll:true})})
}catch{
 locked=true
 $('#alert').textContent='Хранилище недоступно или формат данных не поддерживается. Изменения заблокированы, данные сохранены без изменений.'
 $('#backup').disabled=$('#add').disabled=$('#home').disabled=true
}


// Google Calendar. Данные и токен живут только в памяти вкладки.
function calendarDay(events,date){
 const a=+new Date(date+'T00:00:00'), b=+new Date(next(date,1)+'T00:00:00')
 const time=t=>pad(new Date(t).getHours())+':'+pad(new Date(t).getMinutes())
 const rows=[]
 for(const e of events){
   if(e.status==='cancelled')continue
   if(e.start.date){
     if(e.start.date<=date&&date<e.end.date)rows.push('Весь день')
     continue
   }
   const start=Date.parse(e.start.dateTime),end=Date.parse(e.end.dateTime)
   if(start<b&&end>a)rows.push((start<a?'00:00':time(start))+'–'+(end>=b?'24:00':time(end)))
 }
 return rows.sort((a,b)=>a===b?0:a==='Весь день'?-1:b==='Весь день'?1:a.localeCompare(b))
}
async function calendarWeek(token,date,signal){
 const url=new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events')
 url.search=new URLSearchParams({
   singleEvents:'true',showDeleted:'false',maxResults:'250',
   fields:'nextPageToken,items(id,start,end,status)',
   timeMin:new Date(date+'T00:00:00').toISOString(),
   timeMax:new Date(next(date,7)+'T00:00:00').toISOString(),
   timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone
 })
 const result=new Map()
 for(;;){
   const response=await fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',signal})
   if(!response.ok)throw new Error(String(response.status))
   const page=await response.json()
   for(const event of page.items||[])result.set(event.id,event)
   if(!page.nextPageToken)return [...result.values()]
   url.searchParams.set('pageToken',page.nextPageToken)
 }
}
function setupCalendar(clientId){
 if(!clientId||location.origin!=='https://radaliya.github.io'||locked)return
 const area=document.createElement('section')
 area.id='calendar'
 $('#list').before(area)
 const controls=element(area,'div',null,'bar')
 const connect=button(controls,'Загрузка Google…',authorize); connect.disabled=true
 const stop=button(controls,'Отключить',()=>clear('Календарь отключён.'))
 const info=element(area,'small','Только даты и время. Доступ на чтение.')
 info.setAttribute('role','status')
 const lines=element(area,'div')
 stop.hidden=true
 let events=[],token='',expires=0,request,expiryTimer,client
 function draw(){
   lines.replaceChildren()
   for(const value of calendarDay(events,selected)){
     const row=element(lines,'div',null,'row')
     element(row,'strong',value)
     element(row,'span','Событие календаря')
   }
 }
 function clear(message){
   clearTimeout(expiryTimer)
   request?.abort()
   token='';events=[];request=null
   stop.hidden=true;connect.disabled=false
   connect.textContent='Подключить Google Календарь'
   info.textContent=message
   draw()
 }
 function authorize(){
   if(token)return sync()
   if(!client)return
   client.requestAccessToken()
 }
 async function sync(){
   if(!token||request||document.hidden)return
   if(Date.now()>=expires)return clear('Доступ истёк. Подключите календарь заново.')
   const current=request=new AbortController()
   const timer=setTimeout(()=>current.abort(),30000)
   info.textContent='Обновляем календарь…'
   try{
     const fresh=await calendarWeek(token,now(),current.signal)
     if(request!==current)return
     events=fresh
     draw()
     info.textContent='За 7 дней — '+events.length+' · Обновлено в '+new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})
   }catch(error){
     if(request!==current)return
     if(error.message==='401')clear('Доступ истёк. Подключите календарь заново.')
     else info.textContent='Обновление не удалось. Данные могут устареть. Повторите попытку.'
   }finally{
     clearTimeout(timer)
     if(request===current)request=null
   }
 }
 function load(){
   connect.disabled=true
   const lib=document.createElement('script')
   lib.src='https://accounts.google.com/gsi/client'
   lib.onerror=()=>{
     info.textContent='Не удалось загрузить вход Google.'
     connect.disabled=false;connect.onclick=load;connect.textContent='Повторить загрузку'
   }
   lib.onload=()=>{
     const scope='https://www.googleapis.com/auth/calendar.events.owned.readonly'
     client=google.accounts.oauth2.initTokenClient({
       client_id:clientId,scope,include_granted_scopes:false,
       error_callback:()=>clear('Окно входа закрыто или заблокировано.'),
       callback:r=>{
         if(!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope))
           return clear('Доступ к календарю не предоставлен.')
         clear('')
         token=r.access_token
         const duration=Number(r.expires_in)*1000
         expires=Date.now()+duration
         expiryTimer=setTimeout(()=>clear('Доступ истёк. Подключите календарь заново.'),duration)
         connect.textContent='Обновить';stop.hidden=false
         sync()
       }
     })
     connect.disabled=false;connect.onclick=authorize;connect.textContent='Подключить Google Календарь'
   }
   document.head.append(lib)
 }
 document.addEventListener('planner-date',draw)
 document.addEventListener('visibilitychange',sync)
 setInterval(sync,300000)
 load()
}
setupCalendar('701357401581-3tcruj1dabq637c438s3705m8q36fr5l.apps.googleusercontent.com')
