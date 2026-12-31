import { requestJson } from "../../shared/api.js";
import { workbook } from "./excel.js";
import template from "./workspace.html?raw";
import styles from "./workspace.css?inline";
import { createClientUuid } from "../../shared/client-id.js";
import { executionReason, hasChainConflict } from "./execution.js";

export function mountCases(host, projectSlot) {
 const root = host.shadowRoot ?? host.attachShadow({mode:"open"});
 root.innerHTML = "<style>"+styles+"</style>"+template;
 const { hub, trigger, mark, trail, picker, parents, branches, project, child, heading, total, bulk, action, hint, tabs, board, receipt, library, tree, moduleFilter, req, q, priority, stateFilter, modeFilter, promote, add, rows, count, panel } = Object.fromEntries(Array.from(root.querySelectorAll("[id]"), node=>[node.id,node]));

const examples = import.meta.env.MODE === "cases-test" || (import.meta.env.DEV && location.pathname === "/management/cases-preview")
const endpoint='/api/v1/testing/workspaces'
const status=root.querySelector('.case-heading small')
const permissions=new Set()
const can=key=>examples||permissions.has('cases:'+key)
let actor='我', actorId='', ready=examples, catalogPending=[], durable=false
const saved=new Map(), pending=new Set(), failures=new Map()
const keyFor=p=>p.catalogId?'catalog:'+p.catalogId:p.localId
function pack(p){
 const {added,catalogId,localId,...doc}=p
 if(catalogId)doc.name=catalogId
 doc.logs=p.logs.map(l=>({values:[...l],scope:l.scope,plan:l.plan,index:l.index}))
 return JSON.stringify(doc)
}
function unpack({document:d,id,revision}){
 const p={...d,added:new Set(),logs:d.logs.map(({values,...meta})=>Object.assign(values,meta))}
 if(id.startsWith('local:'))p.localId=id
 else p.catalogId=id.slice(8)
 saved.set(id,{revision,text:pack(p)})
 return p
}
function feedback(){
 if(examples)return
 const failed=failures.values().next().value
 status.textContent=failed?'未保存 · '+failed:pending.size?'保存中…':(!can('edit')?'只读用例 · ':'')+(durable?'已同步':'内存存储 · 服务重启后重置')
 status.style.color=failed?'#bd3423':''
 backup.hidden=!failed
}
const backup=document.createElement('button')
backup.hidden=true;backup.textContent='导出未保存数据'
backup.onclick=()=>downloadFile('unsaved.json',JSON.stringify(projects.filter(p=>failures.has(keyFor(p))).map(p=>({id:keyFor(p),document:JSON.parse(pack(p))}))))
status.after(backup)
async function persist(p=current){
 if(examples||!ready||!p||p.plans.some(x=>x.status==='演练中'))return
 const id=keyFor(p)
 if(!id||pending.has(id)||failures.has(id))return
 let base=saved.get(id)
 let text=pack(p)
 if(base?.text===text)return
 pending.add(id);feedback()
 try{
  while(base?.text!==text){
   const result=await requestJson(endpoint,{method:'PUT',body:JSON.stringify({id,revision:base?.revision||0,document:JSON.parse(text)})})
   base={revision:result.revision,text}
   saved.set(id,base)
   if(p.plans.some(x=>x.status==='演练中'))break
   text=pack(p)
  }
 }catch(error){failures.set(id,error.message||'连接失败，请先导出备份')}
 finally{pending.delete(id);feedback()}
}
function loadWorkspaces(){
 status.textContent='正在读取项目…'
 root.querySelector('main').inert=true
 requestJson(endpoint).then(result=>{
  if(controller.signal.aborted)return
  actor=result.actor;actorId=result.actorId;durable=result.durable
  result.permissions.forEach(k=>permissions.add(k))
  projects.push(...result.rows.map(unpack))
  ready=true
  updateProjects(catalogPending)
  root.querySelector('main').inert=false
  feedback()
 }).catch(()=>{status.textContent='无法读取测试项目，请刷新重试或检查数据库迁移'})
}
const projects=[]
let erp
if (examples) {
const studioGroups=['全部用例','设备连接','灯光控制','场景预设'],studioData=[
[1,'首次配对并连接设备','P0','林悦','设备处于配对模式，蓝牙权限已开启','扫描附近设备并选择目标灯具','设备显示已连接，可进入控制页'],
[1,'断开蓝牙后恢复连接','P0','周航','已连接灯具','关闭蓝牙，再开启并点击重连','连接恢复，设备列表无重复项'],
[2,'调节亮度至最低值','P1','林悦','灯具已连接','将亮度滑块拖至最左侧','读数与灯具支持的最低亮度一致'],
[2,'切换色温后同步设备状态','P1','陈晨','设备支持双色温','设置为 5600 K','灯具与应用均显示 5600 K'],
[3,'保存并重新载入场景','P1','周航','已添加两盏灯','保存场景，修改亮度后重新载入','两盏灯恢复保存时的亮度'],
[3,'同名场景保存提示','P2','陈晨','已存在同名场景','输入相同名称并保存','提示名称重复',true]]
projects.push(
{prefix:'ST-',version:'3.2',groups:studioGroups,data:studioData,needs:['ST-R01 蓝牙配对','ST-R02 断线恢复','ST-R03 亮度和色温','ST-R04 场景管理'],links:[[0],[0,1],[2],[2],[3],[]],added:new Set()},
{prefix:'CC-',version:'2.0',groups:['全部用例','设备管理','快捷操作'],data:[
[1,'USB 热插拔识别','P0','林悦','客户端已打开','插入 USB 设备','自动显示设备信息'],
[2,'保存快捷键配置','P1','陈晨','已选择设备','绑定快捷键后重启','快捷键仍生效'],
[2,'重复快捷键冲突提示','P2','周航','已有绑定','再次绑定同一按键','提示冲突',true]],needs:['CC-R01 USB 设备识别','CC-R02 自定义快捷键'],links:[[0],[1],[]],added:new Set()})
erp={prefix:'Q7-',version:'3.5',added:new Set(),children:['公共用例','采购管理','销售管理','库存管理'],groups:['全部用例','登录与权限','采购订单','采购入库','销售订单','销售退货','库存查询','库存调拨'],owners:[0,0,1,1,2,2,3,3],dirs:[-1,0,1,1,2,2,3,3],needs:['Q7-R01 统一身份校验','Q7-R02 采购审批','Q7-R03 订单履约','Q7-R04 仓库调拨'],links:[[0],[0],[1],[1],[2],[2],[3],[3]],data:[
[1,'账号密码登录','P0','林悦','账号已启用','输入正确的账号和密码','进入工作台'],
[1,'会话超时后重新认证','P1','林悦','登录会话已失效','打开业务单据','要求重新登录'],
[2,'采购单提交审批','P0','周航','已填写供应商和明细','提交采购单','状态变更为待审核'],
[3,'分批入库更新剩余数量','P1','周航','采购单数量为 10','入库 4 件','剩余 6 件'],
[4,'库存不足时拦截发货','P0','陈晨','可用数量为 2','尝试发货 3 件','提示库存不足'],
[5,'退货单关联原订单','P1','陈晨','订单已发货','发起退货','显示原单号和数量'],
[6,'按仓库筛选可用库存','P1','王宁','存在多个仓库','选择 A 仓','仅展示 A 仓库存'],
[7,'跨仓调拨数量守恒','P0','王宁','A 仓有 10 件，B 仓为空','完成 3 件调拨','A 仓 7 件，B 仓 3 件']]}
projects.push(erp)
;[['蓝牙配对','连接恢复','亮度控制','色温控制','场景存储','场景存储'],['设备识别','快捷键','快捷键'],['身份认证','会话管理','审批流程','收货登记','发货校验','售后服务','库存检索','仓间调拨']].forEach((names,j)=>projects[j].data.forEach((d,i)=>d[8]=names[i]))
project.replaceChildren(...["Studio","Control Center","ERPQ7"].map(name=>new Option(name,name)))
project.selectedIndex=2
}
function moduleNames(at){
 return [...new Set(data.filter((d,i)=>visible(own(i),at)).map(d=>d[8]))]
}
function moduleField(value='',at=scope){
 return '<label>所属模块<input id="caseModule" list="moduleChoices" required maxlength="60" placeholder="选择已有模块或输入新模块" value="'+esc(value)+'" data-input="clearError()"></label><datalist id="moduleChoices">'+moduleNames(at).map(m=>'<option value="'+esc(m)+'"></option>').join('')+'</datalist>'
}
function readModule(){
 const input=panel.querySelector('#caseModule'),m=input.value.trim()
 if(!m){input.setCustomValidity('请填写所属模块');input.reportValidity()}
 return m
}
let scope=-1
function visible(owner,at=scope){return !current.children||(at<0?!current.archivedChildren?.includes(owner):owner===at||owner===0)}
function own(i){return current.owners?.[i]}
function label(i){return current.children?(i<0?'全项目':esc(current.children[i])):esc(project.value)}
let nextProjectNumber = projects.length + 1;
function emptyProject(name, version, dir, platforms) {
 return {
  name, localId:"local:"+createClientUuid(), prefix: "P" + (examples?nextProjectNumber++:createClientUuid().replaceAll("-","").slice(0,12).toUpperCase()) + "-", version, groups: ["全部用例", dir], platforms,
  data: [], links: [], added: new Set(), needs: [], info: [], suites: [], plans: [], logs: []
 };
}
function createProject(){
 form('新建项目',field('项目名称','name')+field('初始版本','version','1.0')+'<label>适配平台　<select name="platform"><option>Web</option><option>移动端</option><option>桌面端</option></select></label>'+field('首个功能目录','dir','基础功能')+'<small>创建后可直接编写用例，也可以在顶部继续新建子项目。</small>',get=>{
 const name=get('name'),dir=get('dir'),v=get('version')
 if(!name||!dir||!v)return '请填写完整的项目信息'
 if([...project.options].some(o=>o.value.toLowerCase()===name.toLowerCase()))return '项目名称已存在'
 projects.push(emptyProject(name,v,dir,{Web:['Chrome','Edge'],移动端:['Android','iOS'],桌面端:['Windows','macOS']}[get('platform')]))
 project.add(new Option(name,name));project.selectedIndex=projects.length-1;pageIndex=1;switchProject()
 },'创建并进入项目')
 panel.querySelector('small').textContent='测试管理 / 项目'
}
function manageChildren(){
 const a=current
 form('新建子项目','<p>所属项目　<strong>'+esc(project.value)+'</strong></p>'+(a.children?'<small>已有子项目　'+a.children.slice(1).map(esc).join(' · ')+'</small>':'<label>现有目录、用例及需求归属<select name="origin"><option value="shared">项目公共内容</option><option value="child">新建的子项目</option></select></label><small>已有套件、计划及记录保留在全项目视图。</small>')+field('子项目名称','name')+field('首个功能目录','dir','基础功能'),get=>{
 let name=get('name'),dir=get('dir')
 if(!name||!dir||a.children?.includes(name)||['全部子项目','公共用例','全项目'].includes(name))return '请填写目录和不重复的子项目名称'
 if(!a.children){
 const origin=get('origin')==='child'?1:0
 if(origin&&a.groups.includes(dir))return '新目录与已有目录重名，请更换名称'
 a.children=['公共用例'];a.owners=a.data.map(()=>origin);a.dirs=a.groups.map((_,i)=>i?origin:-1)
 if(origin){a.groups.push('公共功能');a.dirs.push(0)}
 a.info.forEach(x=>x.scope=origin);[...a.suites,...a.plans,...a.logs].forEach(x=>x.scope=-1)
 }
 a.children.push(name);a.groups.push(dir);a.dirs.push(a.children.length-1)
 pageIndex=1;switchProject();child.value=a.children.length-1;changeScope()
 },'新建并进入子项目')
}
const shapes={
home:'M3 10 12 3l9 7v10H3z M9 20v-7h6v7',list:'M5 4h14v16H5z M9 9h6 M9 14h6',case:'M8 4H4v17h16V4h-4 M8 2h8v5H8z M8 13l3 3 5-6',box:'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 5 9-5 M12 12v9',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l4 2',grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',gear:'M3 7h6m4 0h8 M3 17h10m4 0h4 M9 4h4v6H9z M13 14h4v6h-4z',down:'M5 9l7 7 7-7',folder:'M3 5h7l2 3h9v11H3z',report:'M4 20V9 M11 20V4 M18 20v-7'}
function icon(k){return '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="'+shapes[k]+'"/></svg>'}
root.querySelectorAll('[data-ico],aside summary').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.ico||'report')))
function settings(){openPanel('项目设置',btn('新建项目','createProject()')+' '+btn('新建子项目','manageChildren()'))}
// Keep the picker mounted across route changes, sharing the workspace selection.
const pickerRoot = projectSlot.shadowRoot ?? projectSlot.attachShadow({ mode: "open" });
pickerRoot.replaceChildren(root.querySelector("style").cloneNode(true), hub);
const pickerEl = picker;
function closeHub(){pickerEl.hidden=true;trigger.setAttribute('aria-expanded','false')}
function toggleHub(){
 if(!pickerEl.hidden)return closeHub()
 pickerEl.hidden=false;trigger.setAttribute('aria-expanded','true')
 const origin = hub.getBoundingClientRect().left;
 pickerEl.style.left = Math.max(12 - origin, Math.min(0, document.documentElement.clientWidth - origin - pickerEl.offsetWidth - 12)) + "px";
 pickerEl.querySelectorAll('.active').forEach(x=>x.scrollIntoView({block:'nearest'}))
}


hub.addEventListener('focusout',e=>{if(e.relatedTarget&&!hub.contains(e.relatedTarget))closeHub()})
function chooseParent(i){if(draftView&&!confirm('切换项目会清除未保存的编辑，继续吗？'))return;project.selectedIndex=i;switchProject();parents.children[i].focus({preventScroll:true})}
function navigateScope(i){if(draftView&&!confirm('切换子项目会清除未保存的编辑，继续吗？'))return;closeHub();trigger.focus();child.value=i;changeScope()}
function syncNav(){
 mark.textContent=Array.from(project.value)[0]
 trail.textContent=project.value+(current.children?'  /  '+(scope<0?'全部子项目':current.children[scope]):'')
 parents.innerHTML=join([...project.options],(x,i)=>'<button class="'+(i===project.selectedIndex?'active':'')+'" data-click="chooseParent('+i+')">'+icon('box')+esc(x.text)+'</button>')
 branches.innerHTML=current.children?join(['全部子项目',...current.children],(n,j)=>'<button class="'+(scope===j-1?'active':'')+'" data-click="navigateScope('+(j-1)+')">'+icon(j===0?'grid':j===1?'box':'folder')+esc(n)+(current.archivedChildren?.includes(j-1)?' · 已归档':'')+'<b>'+data.filter((d,i)=>!d[10]&&(!j||own(i)===j-1)).length+'</b></button>'):'<small>暂无子项目</small>'
 heading.textContent=titles[pageIndex]
 total.textContent=[needs,current.data,current.suites,current.plans,current.logs][pageIndex].filter((x,k)=>pageIndex===1?!!x[10]===(stateFilter.value==="回收站")&&visible(own(k)):!current.children||scope<0||(pageIndex===1?visible(own(k)):(pageIndex===0?current.info[k]:x).scope===scope)).length
}
function changeScope(){quick='';sortKey='';draftView=null;draftNotice.hidden=true;modeFilter.value=stateFilter.value="";moduleFilter.value="";receipt.hidden=true;
 scope=current.children?+child.value:-1;group=0;selected.clear();priority.value=q.value=''
 hint.textContent=!current.children?'当前项目暂无子项目，可点击上方「＋ 新建子项目」添加。':scope<0?'汇总全部子项目。新建用例时按目录确定归属，可跨子项目组建套件。':scope===0?'公共用例由项目统一维护，所有子项目均可引用。':'当前显示'+current.children[scope]+'及公共用例。公共用例可加入套件，请在公共用例库维护。'
 refreshNeeds();show(pageIndex)
}
let group=0,selected=new Set(),added,groups,data,needs,links,prefix,version
function switchProject(){
 hub.hidden=false;root.querySelector('.case-heading').hidden=false
;({added,groups,data,needs,links,prefix,version}=projects[project.selectedIndex])
group=0;selected.clear();priority.value=q.value=''
current=projects[project.selectedIndex];child.hidden=true
child.innerHTML='<option value="-1">全部子项目</option>'+join(current.children||[],(v,i)=>'<option value="'+i+'">'+esc(v)+'</option>');changeScope()
}
function refreshNeeds(){
req.innerHTML='<option value="">全部需求</option><option value="-1">未关联需求</option>'+needs.map((n,i)=>!visible(current.info[i].scope)?'':'<option value="'+i+'">'+esc(n)+'</option>').join('')
render()
}
function editor(ids,at=scope){return '<fieldset><legend>关联项目需求 · 可多选</legend>'+needs.map((n,i)=>!visible(current.info[i].scope,at)?'':'<label><input type="checkbox" name="need" value="'+i+'" '+(ids.includes(i)?'checked':'')+'>'+esc(n)+'</label>').join('')+'</fieldset>'}
function readLinks(){return Array.from(panel.querySelectorAll('[name=need]:checked'),x=>Number(x.value))}
const modeLabels={AI:'AI 自动执行',复核:'AI 执行前确认',人工:'人工执行'}
function caseState(d){return d[7]?(d[7]===true?'草稿':d[7]):'可用'}
const listElement = id => library.querySelector('#'+id)
const filterBox = listElement('filters'), filterToggle = listElement('openFilters')
const pageSelect = listElement('selectPage'), batch = listElement('batchBar')
const filterInputs = [moduleFilter, req, priority, stateFilter, modeFilter]
const activeFilters=document.createElement('div')
activeFilters.className='activeFilters'
filterBox.after(activeFilters)
const draftNotice=document.createElement('div')
draftNotice.className='draftNotice'
draftNotice.hidden=true
library.before(draftNotice)
function updateDraftNotice(){
 draftNotice.hidden=!draftView||pageIndex!==1||panel.open
 if(draftNotice.hidden)return
 const {index,copy,initialLinks}=draftView
 const resume=document.createElement('button')
 resume.textContent='继续编辑'
 resume.onclick=()=>editCase(index,initialLinks,copy)
 const label=document.createElement('span')
 label.textContent='未保存 · '+(copy?'复制用例':index<0?'新建用例':idOf(index)+' '+data[index][1])+'（切换用例或刷新后清除）'
 draftNotice.replaceChildren(label,resume)
}
panel.addEventListener('close',updateDraftNotice)
function updateFilterTags(){
 activeFilters.replaceChildren()
 if(!filterBox.hidden)return
 for(const control of filterInputs){
  if(!control.value)continue
  const chip=document.createElement('button')
  const text=control.selectedOptions[0].text
  chip.textContent=text+' ×'
  chip.title='移除筛选 · '+text
  chip.onclick=()=>{
   if(control===stateFilter&&control.value==='回收站')selected.clear()
   control.value=''
   render()
  }
  activeFilters.append(chip)
 }
}
function toggleFilters(open) {
 filterBox.hidden = !open
 filterToggle.setAttribute('aria-expanded', String(open))
 updateFilterTags()
 if(quick){
  const chip=document.createElement('button')
  chip.textContent=quick+' ×';chip.onclick=()=>{quick='';sortKey='';render()}
  activeFilters.append(chip);activeFilters.hidden=false
 }
}
filterToggle.onclick = () => toggleFilters(filterBox.hidden)
function clearCaseFilters(){
 quick='';sortKey=''
 for(const field of filterInputs) field.value=''
 q.value=''
 group=0
 selected.clear()
 render()
}
listElement('clearFilters').onclick = clearCaseFilters
listElement('clearSelection').onclick = () => {selected.clear();render()}
pageSelect.onchange = () => {
 for(const el of rows.querySelectorAll('input:enabled')){
  if(pageSelect.checked) selected.add(+el.dataset.index)
  else selected.delete(+el.dataset.index)
 }
 render()
}
function updateCaseTools(){
 updateFilterTags()
 if(quick){
  const chip=document.createElement('button')
  chip.textContent=quick+' ×';chip.onclick=()=>{quick='';sortKey='';render()}
  activeFilters.append(chip);activeFilters.hidden=false
 }
 const n=filterInputs.filter(el=>el.value).length
 listElement('filterCount').textContent=n?' · '+n:''
 filterToggle.classList.toggle('on',n>0)
 const checks=rows.querySelectorAll('input:enabled')
 const checked=rows.querySelectorAll('input:checked').length
 pageSelect.disabled=!checks.length
 pageSelect.checked=!!checks.length&&checked===checks.length
 pageSelect.indeterminate=checked>0&&checked<checks.length
 batch.hidden=!selected.size
 listElement('selectionCount').textContent='已选 '+selected.size+' 条'+(selected.size>checked?'（含隐藏 '+(selected.size-checked)+' 条）':'')
 listElement('exportList').disabled=!selected.size&&!rows.querySelector('input')
 listElement('exportList').textContent=selected.size?'导出所选':'导出 JSON'
}
let quick='',sortKey='',descending=false,pageNo=1,matched=[],hiddenColumns=new Set()
const pager=document.createElement('span')
count.after(pager)
function more(){
 const labels=['编号','用例标题','所属模块','关联需求','优先级','维护人','用例状态','执行方式']
 const options=['我的用例','最近编辑','待评审','未关联需求','未执行','回收站']
 openPanel('用例工具','<h3>快捷筛选</h3>'+join(options,(v,i)=>btn(v,'quickView('+i+')'))+
 '<h3>导出</h3>'+btn('导出 Excel','excelExport()')+'<p>优先导出勾选项，未勾选时导出全部筛选结果。</p>'+
 '<h3>维护</h3>'+btn('目录、模块与子项目','manageTree()')+
 '<h3>显示列</h3>'+join(labels,(n,i)=>i===1?'':check('column',i+1,n,!hiddenColumns.has(i+1)))+
 '<small>点击表头排序，拖动表头右侧调整列宽。</small>')
 panel.querySelectorAll('[name=column]').forEach(el=>el.onchange=()=>{
  if(el.checked)hiddenColumns.delete(+el.value);else hiddenColumns.add(+el.value)
  render()
 })
}
function quickView(i){
 panel.close();selected.clear();group=0;clearCaseFilters()
 if(i===0)quick='我的用例'
 if(i===1){sortKey='最近编辑';descending=true;quick='最近编辑'}
 if(i===2)stateFilter.value='待评审'
 if(i===3)req.value='-1'
 if(i===4)quick='未执行'
 if(i===5)stateFilter.value='回收站'
 render()
}
function changePage(delta){pageNo+=delta;render(true)}
function layoutList(){
 for(const tr of rows.closest('table').rows)if(tr.cells.length>1)for(const cell of tr.cells)cell.hidden=hiddenColumns.has(cell.cellIndex)
 pager.innerHTML=matched.length>50?btn('上一页','changePage(-1)')+pageNo+' / '+Math.ceil(matched.length/50)+btn('下一页','changePage(1)'):''
}
const tableHead=rows.closest('table').tHead.rows[0]
for(const th of [...tableHead.cells].slice(1)){
 const key=th.textContent
 const button=document.createElement('button')
 button.textContent=key
 button.onclick=()=>{
  descending=sortKey===key&&!descending;sortKey=key
  for(const b of tableHead.querySelectorAll('button'))b.textContent=b.dataset.title
  button.textContent=key+(descending?' ↓':' ↑');render()
 }
 button.dataset.title=key
 const grip=document.createElement('span')
 grip.className='resizeCol'
 grip.onpointerdown=e=>{
  const x=e.clientX,start=th.offsetWidth
  grip.setPointerCapture(e.pointerId)
  grip.onpointermove=ev=>th.style.width=th.style.minWidth=Math.max(75,start+ev.clientX-x)+'px'
  grip.onlostpointercapture=()=>grip.onpointermove=null
 }
 th.replaceChildren(button,grip)
}
function sortValue(i){
 const d=data[i]
 return ({'编号':i,'用例标题':d[1],'所属模块':d[8],'关联需求':links[i].map(n=>needs[n]).join(),'优先级':d[2],'维护人':d[3],'用例状态':caseState(d),'执行方式':meta(d).mode,'最近编辑':d[11]?.[0]?.timestamp||0})[sortKey]??i
}
function restoreMany(){
 const ids=[...selected]
 if(ids.some(i=>data.some((x,j)=>i!==j&&(!x[10]||selected.has(j))&&x[0]===data[i][0]&&x[1].toLowerCase()===data[i][1].toLowerCase()&&x[8].toLowerCase()===data[i][8].toLowerCase())))return alert('存在同名用例，请逐条核对')
 if(!confirm('恢复已选 '+ids.length+' 条用例？'))return
 for(const i of ids)changeCase(i,'批量恢复',d=>d[10]=false)
 selected.clear();render();persist()
}
function render(keepPage=false){
if(keepPage!==true)pageNo=1
matched=[]
const previousModule=moduleFilter.value,choices=moduleNames(scope)
moduleFilter.innerHTML='<option value="">全部模块</option>'+choices.map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join('')
if(choices.includes(previousModule))moduleFilter.value=previousModule
syncNav()
tree.innerHTML=groups.map((g,i)=>i&&!visible(current.dirs?.[i])?'':(current.children&&i&&current.dirs[i]!==current.dirs[i-1]?'<small>'+label(current.dirs[i])+'</small>':'')+'<button class="'+(group===i?'on':'')+'" data-click="selectGroup('+i+')"><b>'+data.filter((d,j)=>!!d[10]===(stateFilter.value==="回收站")&&visible(own(j))&&(!i||d[0]===i)).length+'</b>'+icon(i?'folder':'grid')+esc(g)+'</button>').join('')
rows.innerHTML=''
const executed=new Set(current.logs.map(l=>l[2].split(' ')[0]))
data.forEach(([g,t,p,u,c,s,e,draft],i)=>{
if(quick==='我的用例'&&u!==actor||quick==='未执行'&&executed.has(idOf(i)))return
if(!visible(own(i)))return
const state=caseState(data[i]),mode=meta(data[i]).mode
if(modeFilter.value&&mode!==modeFilter.value)return
if(stateFilter.value==='回收站'?!data[i][10]:data[i][10]||stateFilter.value&&state!==stateFilter.value)return
let id=idOf(i)
let names=links[i].map(k=>needs[k])
if(req.value==='-1'?names.length:req.value!==''&&!links[i].includes(+req.value))return
if(moduleFilter.value&&moduleFilter.value!==data[i][8]||group&&group!==g||priority.value&&priority.value!==p||!(id+t+data[i][8]+names.join(' ')).toLowerCase().includes(q.value.trim().toLowerCase()))return
matched.push(i)
})
if(sortKey)matched.sort((a,b)=>(descending?-1:1)*String(sortValue(a)).localeCompare(String(sortValue(b)),'zh-CN',{numeric:true}))
pageNo=Math.max(1,Math.min(pageNo,Math.ceil(matched.length/50)))
matched.slice((pageNo-1)*50,pageNo*50).forEach(i=>{
const [g,t,p,u]=data[i],id=idOf(i),state=caseState(data[i]),mode=meta(data[i]).mode,names=links[i].map(k=>needs[k])
let r=rows.insertRow()
r.innerHTML='<td><input type="checkbox" '+(data[i][10]&&scope>0&&!own(i)?'disabled':selected.has(i)?'checked':'')+'></td><td><small>'+id+'</small></td><td></td><td>'+(names.map(esc).join('<br>')||'未关联')+'</td><td><i class="'+p+'">'+p+'</i></td><td>'+esc(u)+'</td><td class="life" data-life="'+state+'">'+state+'</td><td class="execution">'+modeLabels[mode]+'</td>'
const versionLink=document.createElement('button')
versionLink.className='versionLink';versionLink.textContent='v'+meta(data[i]).v+' · 记录';versionLink.title='查看编辑记录'
versionLink.onclick=e=>{e.stopPropagation();historyOf(i)}
r.cells[1].append(versionLink)
r.querySelector('input').setAttribute('aria-label','选择 '+id);r.querySelector('input').dataset.index=i;r.cells[2].textContent=t;r.insertCell(3).textContent=data[i][8]
if(current.children)r.cells[2].insertAdjacentHTML('beforeend','<small>'+label(own(i))+(scope>0&&!own(i)?' · 可引用':'')+'</small>')
const titleButton=document.createElement('button')
titleButton.className='case-name';titleButton.textContent=t
r.cells[2].firstChild.replaceWith(titleButton)
r.onclick=a=>{
 if(a.target.type==='checkbox'){
  a.target.checked?selected.add(i):selected.delete(i)
  updateSelection()
 }else detail(i)
}
})
if(!rows.rows.length){
 const empty=rows.insertRow().insertCell()
 empty.colSpan=9;empty.className='empty-case'
 const filtered=quick||group||q.value||filterInputs.some(field=>field.value)
 empty.textContent=filtered?'没有符合条件的用例':'当前范围暂无用例'
 const next=document.createElement('button')
 next.textContent=filtered?'清除筛选':'新建用例'
 next.disabled=!filtered&&!can('edit');next.onclick=filtered?clearCaseFilters:()=>createCase()
 empty.append(next)
}
layoutList();updateSelection()
}
function updateSelection(){
 updateCaseTools()
 const picked=[...selected]
 const drafts=picked.filter(i=>data[i][7]===true&&!(scope>0&&own(i)===0))
 const unavailable=picked.filter(i=>data[i][7]||data[i][10])
 promote.hidden=!drafts.length
 promote.textContent='转为可用（'+drafts.length+'）'
 add.disabled=!picked.length||unavailable.length>0
 let warning=batch.querySelector('.selection-warning')
 if(!warning){
  warning=document.createElement('span')
  warning.className='selection-warning'
  warning.setAttribute('role','status')
  batch.append(warning)
 }
 warning.hidden=!unavailable.length
 if(unavailable.length){
  warning.textContent=unavailable.length+' 条非可用用例，暂不能创建套件。'
  if(picked.length>unavailable.length){
   const keep=document.createElement('button')
   keep.textContent='仅保留可用项'
   keep.onclick=()=>{unavailable.forEach(i=>selected.delete(i));render()}
   warning.append(keep)
  }
 }
 count.textContent='共 '+matched.length+' 条'
 const trash=stateFilter.value==='回收站'
 for(const b of batch.querySelectorAll('[data-click="batchEdit()"],[data-click="copyAcross()"]'))b.hidden=trash
 listElement('restoreMany').hidden=!trash
 add.hidden=trash;if(trash){promote.hidden=true;const warn=batch.querySelector('[role=status]');if(warn)warn.hidden=true}
}
let draftView=null
function outsidePanel(e){
 const r=panel.getBoundingClientRect()
 return e.target===panel&&(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom)
}
let backdropDown=false
panel.addEventListener('pointerdown',e=>{backdropDown=outsidePanel(e)})
panel.addEventListener('click',e=>{
 if(backdropDown&&outsidePanel(e))panel.close()
 backdropDown=false
})
panel.addEventListener('cancel',e=>{e.preventDefault();panel.close()})
function openPanel(title,body){draftNotice.hidden=true;panel.innerHTML='<button style="float:right" data-click="dismiss()">关闭</button><small>项目 · '+esc(project.value)+'</small><h2></h2>'+body;panel.querySelector('h2').textContent=title;panel.showModal()}
const platformsFor=()=>current.platforms||(current===erp?['Chrome','Edge']:project.selectedIndex?['Windows','macOS']:['Android','iOS'])
function meta(d){return d[9]||{v:1,steps:[[d[5],d[6]]],mode:'AI',fixture:'',platforms:platformsFor(),history:[]}}
function spec(i){
 const d=data[i],m=meta(d)
 return {id:idOf(i),owner:d[3],status:caseState(d),version:m.v,title:d[1],folder:groups[d[0]],module:d[8],scope:current.children?current.children[own(i)]:project.value,priority:d[2],precondition:d[4],mode:m.mode,fixture:m.fixture,platforms:m.platforms,requirements:links[i].map(k=>needs[k]),steps:m.steps.map(([action,expected])=>({action,expected}))}
}
function revision(i){return {v:meta(data[i]).v+1}}
function auditSnapshot(i){return {...spec(i),archived:data[i][10]?'回收站':'用例库'}}
function auditRows(i){
 const d=data[i]
 return d[11]??=[{time:'初始示例',actor:d[3],action:'创建用例',note:'',snap:auditSnapshot(i)}]
}
function logCase(i,action,note='',by=actor){
 const d=data[i],snap=auditSnapshot(i)
 const entries=d[11]??=[]
 entries.unshift({snap,timestamp:Date.now(),time:new Date().toLocaleString('zh-CN',{hour12:false}),actor:by,actorId,action,note})
}
function displayFields(s){
 const values={'维护人':s.owner,'用例标题':s.title,'目录':s.folder,'所属模块':s.module,'用例状态':s.status,'执行方式':modeLabels[s.mode],'优先级':s.priority,'适用平台':s.platforms.join('、'),'前置条件':s.precondition,'测试数据标识':s.fixture,'关联需求':s.requirements.join('、'),'存放位置':s.archived}
 s.steps.forEach((step,j)=>{values['步骤 '+(j+1)+' · 操作']=step.action;values['步骤 '+(j+1)+' · 预期']=step.expected})
 return values
}
function auditHTML(i){
 const list=auditRows(i)
 return '<div class="historyList" hidden><small>按版本显示已提交的变更</small>'+join(list,(entry,k)=>{
 const next=displayFields(entry.snap),prev=k+1<list.length?displayFields(list[k+1].snap):{}
 const changes=[...new Set([...Object.keys(next),...Object.keys(prev)])].filter(key=>prev[key]!==next[key])
 return '<div class="event"><strong>v'+esc(entry.snap.version)+'　'+esc(entry.action)+'</strong><small>'+esc(entry.actor)+'　·　'+esc(entry.time)+'</small>'+(entry.note?'<p>'+esc(entry.note)+'</p>':'')+
 (k&&!data[i][10]&&!(scope>0&&!own(i))?btn('恢复此版本','restoreVersion('+i+','+k+')'):'')+'<details '+(!k?'open':'')+'><summary>'+(list[k+1]?'变更 '+changes.length+' 项':'初始内容')+'</summary>'+join(changes,key=>'<div class="delta"><b>'+esc(key)+'</b>'+(list[k+1]?'<div class="before">原　'+esc(prev[key]||'—')+'</div>':'')+'<div class="after">'+(list[k+1]?'新　':'')+esc(next[key]||'—')+'</div></div>')+'</details></div>'
 })+'</div>'
}
function caseTab(history){
 const sc=panel.querySelector('.caseScroll')
 sc.classList.toggle('reading',history)
 sc.querySelector('.historyList').hidden=!history
 sc.querySelectorAll('.caseNav button').forEach((b,j)=>b.classList.toggle('on',j===Number(history)))
 sc.scrollTop=0
}
function historyOf(i){detail(i);caseTab(1)}

function stepFields(a='',b=''){
 return '<div class="pair"><div class="step-tools"><strong></strong><button type="button" data-op="up">上移</button><button type="button" data-op="down">下移</button><button type="button" data-op="copy">复制</button><button type="button" data-op="delete">删除</button></div><textarea required placeholder="操作">'+esc(a)+'</textarea><textarea required placeholder="可验证的预期结果">'+esc(b)+'</textarea></div>'
}
function setupSteps(f){
 const pairs=f.querySelector('#pairs')
 const undo=document.createElement('button')
 undo.type='button'
 undo.textContent='撤销删除'
 undo.hidden=true
 const removed=[]
 const plus=f.querySelector('#plusStep')
 plus.after(undo)
 function refresh(target){
  Array.from(pairs.children).forEach((row,j)=>{
   const name='步骤 '+(j+1)
   row.querySelector('strong').textContent=name
   row.querySelector('[data-op=up]').disabled=j===0
   row.querySelector('[data-op=down]').disabled=j===pairs.children.length-1
   row.querySelector('[data-op=delete]').disabled=pairs.children.length===1
   row.querySelectorAll('textarea').forEach((area,i)=>area.setAttribute('aria-label',name+(i?' 预期结果':' 操作')))
  })
  undo.hidden=!removed.length
  if(target)target.querySelector('textarea').focus()
 }
 plus.onclick=()=>{pairs.insertAdjacentHTML('beforeend',stepFields());refresh(pairs.lastElementChild)}
 undo.onclick=()=>{
  const {row,index}=removed.pop()
  pairs.insertBefore(row,pairs.children[index]||null)
  refresh(row)
 }
 pairs.onclick=e=>{
  const op=e.target.dataset.op
  if(!op)return
  const row=e.target.closest('.pair')
  if(op==='delete'){
   removed.push({row,index:Array.from(pairs.children).indexOf(row)})
   row.remove()
   refresh()
   return
  }
  if(op==='up')row.previousElementSibling.before(row)
  if(op==='down')row.nextElementSibling.after(row)
  if(op==='copy'){
   row.insertAdjacentHTML('afterend',stepFields(...Array.from(row.querySelectorAll('textarea'),el=>el.value)))
   refresh(row.nextElementSibling)
  }else refresh(row)
 }
 refresh()
}
function detail(i){editCase(i)}
function createCase(ids=[]){editCase(-1,ids)}
function editCase(i,ids=[],copy=false){
 const identity=JSON.stringify([i,copy,ids])
 if(draftView&&draftView.app===current&&draftView.identity===identity&&draftView.scope===scope&&draftView.item===data[i]){
  draftNotice.hidden=true;panel.replaceChildren(...draftView.nodes)
  panel.showModal()
  if(panel.querySelector('.caseNav'))caseTab(0)
  draftView.scroll.scrollTop=draftView.top
  return
 }
 draftView=null
 const old=i>=0,d=old?data[i]:[group,'','P1','我','','','',true,moduleFilter.value],m=meta(d),active=old&&!copy
 const ro=!can('edit')||current.archivedChildren?.includes(scope)||active&&scope>0&&own(i)===0
 if(old)ids=links[i]
 const at=active?own(i):scope<0&&ids.length?current.info[ids[0]].scope:scope
 const options=join(groups,(g,k)=>!k||current.children&&at>=0&&current.dirs[k]!==at?'':'<option value="'+k+'" '+(d[0]===k?'selected':'')+'>'+(current.children?label(current.dirs[k])+' / ':'')+esc(g)+'</option>')
 openPanel(active?idOf(i)+' · v'+m.v:copy?'复制用例':'新建用例',
 (active?'<nav class="caseNav"><button class="on" data-click="caseTab(0)">用例详情</button><button data-click="caseTab(1)">编辑记录 · '+auditRows(i).length+'</button></nav>'+auditHTML(i):'')+
 '<form><fieldset id="caseBody" '+(ro?'disabled':'')+'>'+field('用例标题','title',d[1]+(copy?' · 副本':''))+
 '<div class="cols"><label>用例目录<select name="dir">'+options+'</select></label><label>优先级<select name="priority">'+join(['P0','P1','P2','P3'],n=>'<option '+(n===d[2]?'selected':'')+'>'+n+'</option>')+'</select></label></div>'+
 moduleField(d[8],at)+'<div class="cols"><label>用例状态<select name="lifecycle">'+join(['草稿','待评审','可用','已废弃'],n=>'<option '+(n===(active?caseState(d):'草稿')?'selected':'')+'>'+n+'</option>')+'</select></label><label>执行方式<select name="mode">'+join(['AI','复核','人工'],(n,k)=>'<option value="'+n+'" '+(n===m.mode?'selected':'')+'>'+modeLabels[n]+'</option>')+'</select></label></div>'+field('测试数据标识（选填）','fixture',m.fixture,false)+'<small>只填写数据集名称，请勿录入账号密码或令牌。</small><div class="checks">'+join(platformsFor(),(v,k)=>check('os',k,v,m.platforms.includes(v)))+'</div>'+
 '<label>前置条件<textarea name="before">'+esc(d[4])+'</textarea></label><h3>操作步骤与断言</h3><div id="pairs">'+join(m.steps,z=>stepFields(...z))+'</div><button type="button" id="plusStep">＋ 添加步骤</button><div id="relation">'+editor(ids,at)+'</div>'+(active&&!ro?field('修改说明（选填）','reason','',false):'')+'</fieldset>'+
 (ro?'<p>公共用例只读，可复制到当前子项目。</p>':'<footer class="caseBar"><p role="alert" class="warn"></p><button class="blue" value="ready">保存为可用</button><button value="draft">保存草稿</button></footer>')+'</form>'+
 (active?'<footer>'+btn('复制','copyCase('+i+')')+(ro?'':btn(d[10]?'恢复用例':'移入回收站','archiveCase('+i+')'))+'</footer>':''))
 const f=panel.querySelector('form'),dir=f.elements.dir
 const scroll=document.createElement('div'),bar=f.querySelector('.caseBar')
 scroll.className='caseScroll'
 scroll.append(...panel.childNodes)
 panel.append(scroll)
 if(bar){
  f.id='caseEditor'
  bar.querySelectorAll('button').forEach(b=>b.setAttribute('form',f.id))
  panel.append(bar)
 }
 if(bar){
  const view={identity,index:i,copy,initialLinks:JSON.parse(identity)[2],scope,app:current,item:data[i],nodes:[scroll,bar],scroll,top:0}
  scroll.onscroll=()=>{if(panel.open&&scroll.isConnected)view.top=scroll.scrollTop}
  function updateSave(){
   const stage=f.elements.lifecycle.value
   const save=bar.querySelector('.blue')
   save.textContent=stage==='可用'?'保存为可用':stage==='草稿'?'保存草稿':'保存为'+stage
   bar.querySelector('[value=draft]').hidden=stage==='草稿'
  }
  f.elements.lifecycle.onchange=updateSave;updateSave()
  f.oninput=f.onchange=()=>{draftView=view}
  f.addEventListener('click',e=>{if(e.target.matches('button[type=button]'))draftView=view})
 }
 setupSteps(f)
 function align(){
 const owner=current.dirs?.[+dir.value]
 f.querySelector('#relation').innerHTML=editor(readLinks(),owner)
 f.querySelector('datalist').innerHTML=join(moduleNames(owner),x=>'<option value="'+esc(x)+'"></option>')
 }
 dir.onchange=align;align()
 f.onsubmit=e=>{
 e.preventDefault();if(ro)return
 const fd=new FormData(f),get=n=>fd.get(n).trim(),name=get('title'),mod=readModule(),g=+dir.value
 const steps=[...f.querySelectorAll('.pair')].map(row=>[...row.querySelectorAll('textarea')].map(t=>t.value.trim()))
 const platforms=fd.getAll('os').map(k=>platformsFor()[+k])
 const fail=t=>bar.querySelector('.warn').textContent=t
 if(!name||!mod||!platforms.length||steps.some(z=>z.some(x=>!x)))return fail('请填写标题、模块、操作和预期，并选择适用平台。')
 if(data.some((x,k)=>!(active&&k===i)&&!x[10]&&x[0]===g&&x[1].trim().toLowerCase()===name.toLowerCase()&&x[8].toLowerCase()===mod.toLowerCase()))return fail('该目录和模块下已存在同名用例。')
 const status=e.submitter?.value==='draft'?'草稿':get('lifecycle')
 const draft=status==='草稿'?true:status==='可用'?false:status,rev=active?revision(i):{v:1,history:[]}
 const item=[g,name,get('priority'),active?d[3]:actor,get('before'),...steps[0],draft,mod,{...rev,steps,platforms,mode:get('mode'),fixture:get('fixture')}]
 draftView=null
 if(active){
  const before=auditSnapshot(i),prior=links[i]
  item[10]=d[10];item[11]=auditRows(i);item[12]=idOf(i)
  data[i]=item;links[i]=readLinks()
  if(JSON.stringify({...auditSnapshot(i),version:before.version})===JSON.stringify(before)){
   data[i]=d;links[i]=prior
  }else logCase(i,'编辑用例',get('reason'))
 }else{
  current.owners?.push(current.dirs?.[g]);data.push(item);links.push(readLinks())
  logCase(data.length-1,copy?'复制创建':'创建用例',copy?'来源 '+idOf(i)+' · v'+m.v:'')
 }
 if(!active||pageIndex!==1){
  group=g;selected.clear();moduleFilter.value=req.value=priority.value=q.value=modeFilter.value=stateFilter.value=''
 }
 panel.close();show(1)
 if(active&&!rows.querySelector('input[data-index="'+i+'"]')){
  receipt.textContent=idOf(i)+' 已保存，不在当前筛选范围内。'
  const reveal=document.createElement('button')
  reveal.textContent='定位用例'
  reveal.onclick=()=>{
   receipt.hidden=true
   clearCaseFilters()
   stateFilter.value=data[i][10]?'回收站':''
   q.value=idOf(i)
   render()
  }
  receipt.append(reveal)
  receipt.hidden=false
 }
 }
}
function archiveCase(i){
 const d=data[i]
 if(current.suites.some(s=>s.ids.includes(i)))return openPanel('用例仍在使用','请先从以下套件移除该用例。<p>'+esc(current.suites.filter(s=>s.ids.includes(i)).map(s=>s.name).join('、'))+'</p>')
 if(d[10]&&data.some(x=>!x[10]&&x[0]===d[0]&&x[1].toLowerCase()===d[1].toLowerCase()&&x[8].toLowerCase()===d[8].toLowerCase()))return openPanel('无法恢复','该模块已有同名用例。')
 const reason=d[10]?'':prompt('移入回收站的原因（选填）','');if(reason===null)return
 draftView=null;auditRows(i);d[9]={...meta(d),...revision(i)};d[10]=!d[10];logCase(i,d[10]?"移入回收站":"恢复用例",reason);selected.delete(i);panel.close();render()
}
function batchReady(){
 const candidates=[...selected].filter(i=>data[i][7]===true&&!(scope>0&&own(i)===0))
 if(!candidates.length)return
 openPanel('批量转为可用','<p>以下 '+candidates.length+' 条草稿将生成新版本。包含跨目录选择，请核对范围。</p><ul>'+join(candidates,i=>'<li>'+esc(idOf(i)+' · '+groups[data[i][0]]+' / '+data[i][1])+'</li>')+'</ul><button class="blue">确认转为可用</button>')
 panel.querySelector('.blue').onclick=()=>{
 panel.close()
 for(const i of selected){const d=data[i];if(d[7]===true&&!(scope>0&&own(i)===0)){auditRows(i);d[9]={...meta(d),...revision(i)};d[7]=false;logCase(i,'批量转为可用');if(draftView?.item===d)draftView=null}}
 stateFilter.value='';render();updateDraftNotice()
 }
}
function downloadFile(name,body,type='application/json'){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([body],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}
function changeCase(i,title,change,note=''){
 const d=data[i]
 auditRows(i)
 d[9]={...meta(d),...revision(i)}
 change(d)
 logCase(i,title,note)
 if(draftView?.item===d)draftView=null
}
function restoreVersion(i,k){
 const d=data[i],snap=d[11][k].snap
 if(d[10]||scope>0&&!own(i))return
 const dir=groups.findIndex((g,j)=>j&&g===snap.folder&&(!current.children||current.dirs[j]===own(i)))
 const refs=snap.requirements.map(n=>needs.findIndex(v=>v.split(' ')[0]===n.split(' ')[0]))
 if(dir<1||refs.some(n=>n<0||!visible(current.info[n].scope,own(i)))||data.some((v,j)=>j!==i&&!v[10]&&v[0]===dir&&v[1].toLowerCase()===snap.title.toLowerCase()&&v[8].toLowerCase()===snap.module.toLowerCase()))return alert('目录或需求已变化，或存在同名用例，请手动核对。')
 if(!confirm('将 v'+snap.version+' 恢复为新的待评审版本？'))return
 changeCase(i,'恢复历史版本',row=>{
  const steps=snap.steps.map(s=>[s.action,s.expected])
  row.splice(0,9,dir,snap.title,snap.priority,snap.owner||row[3],snap.precondition,...steps[0],'待评审',snap.module)
  Object.assign(row[9],{steps,mode:snap.mode,fixture:snap.fixture,platforms:snap.platforms})
  links[i]=refs
 },'来源 v'+snap.version)
 panel.close();render()
}
function batchEdit(){
 const ids=[...selected]
 if(!ids.length)return
 if(ids.some(i=>scope>0&&!own(i)))return alert('请在公共用例库中维护公共用例。')
 const select=(title,key,options)=>'<label>'+title+'<select name="'+key+'"><option value="">保持不变</option>'+options+'</select></label>'
 const options=(list,include=()=>true)=>join(list,(v,j)=>include(j)?'<option value="'+j+'">'+esc(v)+'</option>':'')
 form('批量维护 · '+ids.length+' 条','<p>包含隐藏的已选项，提交前请核对编号。</p><small>'+ids.map(idOf).join('、')+'</small>'+
 select('优先级','priority',options(['P0','P1','P2','P3']))+field('模块（选填）','module','',false)+field('维护人（选填）','owner','',false)+
 select('移动至','dir',options(groups.map((g,j)=>current.children?current.children[current.dirs[j]]+' / '+g:g),j=>j>0&&visible(current.dirs?.[j])&&!(scope>0&&!current.dirs[j])))+
 select('追加关联需求','need',options(needs,j=>visible(current.info[j].scope))),get=>{
  const proposed=new Map()
  const seen=new Set()
  for(const [i,d] of data.entries()){
   if(d[10])continue
   let g=d[0],m=d[8]
   if(selected.has(i)){
    g=+get('dir')||g;m=get('module')||m
    const at=current.dirs?.[g],refs=[...new Set([...links[i],...(get('need')?[+get('need')]:[])])]
    if(m.length>60||refs.some(n=>!visible(current.info[n].scope,at)))return idOf(i)+' 的模块过长或需求与目标范围不符'
    if(current.suites.some(s=>s.ids.includes(i)&&!visible(at,s.scope)))return idOf(i)+' 仍被原子项目的套件引用'
    proposed.set(i,{g,m,refs,at})
   }
   const key=JSON.stringify([g,m,d[1]]).toLowerCase()
   if(seen.has(key))return '目标目录和模块存在同名用例'
   seen.add(key)
  }
  for(const [i,{g,m,refs,at}] of proposed)changeCase(i,'批量维护',d=>{
   d[0]=g;d[8]=m;links[i]=refs
   if(current.owners)current.owners[i]=at
   if(get('owner'))d[3]=get('owner')
   if(get('priority'))d[2]='P'+get('priority')
  })
  selected.clear()
 })
}
function copyAcross(){
 const ids=[...selected]
 form('复制 '+ids.length+' 条用例','<p>复制为草稿，不沿用原需求关联及执行记录。</p><label>目标目录<select name="dest">'+join(projects,(p,j)=>join(p.groups,(g,k)=>k?'<option value="'+j+','+k+'">'+esc([p.name,p.children?.[p.dirs?.[k]],g].filter(Boolean).join(' / '))+'</option>':''))+'</select></label>',get=>{
  const [j,g]=get('dest').split(',').map(Number),p=projects[j]
  const incoming=ids.map(i=>{
   const row=structuredClone(data[i].slice(0,10))
   row[0]=g;row[3]=actor;row[7]=true;row[9]={...structuredClone(meta(data[i])),v:1,history:[]}
   return row
  })
  const all=p.data.filter(d=>!d[10]&&d[0]===g).concat(incoming)
  if(new Set(all.map(d=>JSON.stringify([d[1],d[8]]).toLowerCase())).size!==all.length)return '目标模块存在同名用例'
  if(p.platforms&&incoming.some(d=>d[9].platforms.some(os=>!p.platforms.includes(os))))return '目标项目不支持所选用例的平台'
  const sources=ids.map(idOf)
  project.selectedIndex=j;switchProject()
  group=g
  incoming.forEach((d,k)=>{data.push(d);links.push([]);p.owners?.push(p.dirs[g]);logCase(data.length-1,'跨目录复制',sources[k])})
 })
}
function suiteAction(k,op){
 const s=current.suites[k]
 if(op===0){
  if(!confirm('删除套件「'+s.name+'」？历史计划和用例将保留。'))return
  current.suites.splice(k,1)
 }else if(op===1)current.suites.push({...structuredClone(s),archived:false,name:s.name+' · 副本'})
 else s.archived=!s.archived
 show(2);persist()
}
function manageTree(){
 const dirs=join(groups,(g,i)=>i&&visible(current.dirs?.[i])?'<option value="'+i+'">'+esc((current.children?current.children[current.dirs[i]]+' / ':'')+g)+'</option>':'')
 form('管理目录与模块','<label>目录<select name="dir">'+dirs+'</select></label><label>操作<select name="op"><option>重命名目录</option><option>上移目录</option><option>下移目录</option><option>删除空目录</option><option>重命名模块</option>'+(scope>0?'<option>重命名子项目</option><option>归档或恢复子项目</option><option>删除空子项目</option>':'')+'</select></label><label>模块（重命名时使用）<select name="module">'+join(moduleNames(scope),m=>'<option>'+esc(m)+'</option>')+'</select></label>'+field('新名称','title','',false),get=>{
  const j=+get('dir'),name=get('title'),op=get('op'),at=current.dirs?.[j]
  if(op.startsWith('重命名')&&(!name||name.length>60))return '请填写 1 至 60 字的新名称'
  if(op==='重命名模块'){
   if(!can('edit')||!get('module')||moduleNames(scope).includes(name))return '请检查编辑权限和模块名称'
   data.forEach((d,i)=>{if((scope<0||own(i)===scope)&&d[8]===get('module'))changeCase(i,'重命名模块',row=>row[8]=name)})
  }else if(op==='重命名子项目'){
   if(current.children.includes(name))return '子项目重名'
   current.children[scope]=name;child.options[scope+1].text=name
  }else if(op==='归档或恢复子项目'){
   current.archivedChildren??=[]
   current.archivedChildren=current.archivedChildren.includes(scope)?current.archivedChildren.filter(n=>n!==scope):[...current.archivedChildren,scope]
  }else if(op==='删除空子项目'){
   if(current.owners.includes(scope)||[...current.info,...current.suites,...current.plans,...current.logs].some(x=>x.scope===scope))return '请先处理子项目中的用例、需求、套件和执行记录（含回收站）'
   if(!confirm('确认删除空子项目及其目录？'))return '已取消'
   for(let k=groups.length-1;k>0;k--)if(current.dirs[k]===scope)dropDirectory(k)
   current.children.splice(scope,1)
   for(const list of [current.owners,current.dirs])list.forEach((n,i)=>{if(n>scope)list[i]--})
   for(const x of [...current.info,...current.suites,...current.plans,...current.logs])if(x.scope>scope)x.scope--
   current.archivedChildren=current.archivedChildren?.filter(n=>n!==scope).map(n=>n>scope?n-1:n)
   switchProject()
  }else if(op==='重命名目录'){
   if(groups.some((g,i)=>g===name&&current.dirs?.[i]===at))return '目录重名'
   groups[j]=name
  }else if(op==='删除空目录'){
   if(data.some(d=>d[0]===j)||groups.filter((_,i)=>i&&current.dirs?.[i]===at).length<2)return '不能删除含有用例或范围内最后一个目录'
   dropDirectory(j)
  }else{
   const to=j+(op==='上移目录'?-1:1)
   if(to<1||to>=groups.length||current.dirs?.[to]!==at)return '只能在同一范围内排序'
   ;[groups[j],groups[to]]=[groups[to],groups[j]]
   data.forEach(d=>{d[0]=d[0]===j?to:d[0]===to?j:d[0]})
  }
  group=0
 })
}
function dropDirectory(k){
 groups.splice(k,1);current.dirs?.splice(k,1)
 data.forEach(d=>{if(d[0]>k)d[0]--})
}
function excelExport(){
 const ids=selected.size?[...selected]:matched
 const rows=ids.map(i=>{
  const s=spec(i)
  return [s.title,s.priority,s.precondition,s.steps.map(t=>t.action).join('||'),s.steps.map(t=>t.expected).join('||'),s.requirements.map(n=>n.split(' ')[0]).join(','),s.module,s.mode,s.platforms.join(','),s.fixture,s.id,s.folder,s.owner,s.status,s.version]
 })
 downloadFile('Horizon-cases.xlsx',workbook([[...columns,'编号','目录','维护人','状态','版本'],...rows]),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
}
function exportCases(){
 const ids=selected.size?[...selected]:matched
 downloadFile('Horizon-cases.json',JSON.stringify(ids.map(spec),null,2))
}
function folder(){
 form('新建目录',(current.children&&scope<0?'<select name="area">'+join(current.children,(n,i)=>'<option value="'+i+'">'+esc(n)+'</option>')+'</select>':'')+field('目录名','title'),get=>{
 const name=get('title'),at=current.children&&scope<0?+get('area'):scope
 if(!name||groups.some((g,k)=>g===name&&(!current.children||current.dirs[k]===at)))return '目录名称为空或已存在'
 groups.push(name);current.dirs?.push(at);group=groups.length-1
 })
}
let current,pageIndex=1
const titles=['需求管理','用例库','执行套件','AI 执行','执行记录']
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const join=(list,fn)=>list.map(fn).join('')
const btn=(name,code)=>'<button data-click="'+esc(code)+'">'+esc(name)+'</button>'
const idOf=i=>data[i][12]??=prefix+(101+i)
const check=(key,i,label,on)=>'<label><input type="checkbox" name="'+key+'" value="'+i+'" '+(on?'checked':'')+'>'+esc(label)+'</label>'
if (examples) {
for(const item of projects){
 item.info=item.needs.map(n=>({ver:item.version,owner:'林悦',body:n.split(' ')[1],criteria:'',task:''}))
 item.suites=[{name:'核心冒烟测试',ids:[0,1]},{name:'专项回归',ids:item.data.map((_,i)=>i).filter(i=>i&&!item.data[i][7])}]
 item.plans=[];item.logs=[]
}
erp.info.forEach((x,i)=>x.scope=i)
erp.suites=erp.children.map((n,i)=>({name:i?n+'回归':'公共登录验证',scope:i,ids:i?[0,i*2,i*2+1]:[0,1]}))
}
function show(i){
 receipt.hidden=true;pageIndex=i;updateDraftNotice();bulk.hidden=i!==1;syncNav()
 tabs.innerHTML=join(titles,(t,k)=>'<button class="'+(k===i?'on':'')+'" data-click="show('+k+')">'+t+'</button>')
 library.hidden=i!==1;board.hidden=i===1
 action.textContent=['＋ 新建需求','＋ 新建用例','＋ 新建套件','＋ 新建计划','查看执行计划'][i]
 action.onclick=()=>[()=>requirement(),()=>createCase(),()=>makeSuite(),()=>makePlan(),()=>show(3)][i]()
 if(i===1)return render();board.dataset.view=''
 let {info,suites,plans,logs}=current
 function table(head,list,fn,empty){
 let owner=(x,k)=>i===0?info[k].scope:x.scope
 let include=(x,k)=>!current.children||scope<0||owner(x,k)===scope
 let count=list.filter(include).length
 if(!count){
 const messages={0:['暂无需求','创建需求后，可以关联用例并查看自动执行覆盖情况。'],2:['暂无执行套件','从用例库勾选可用用例，组合成回归或专项套件。'],4:['暂无执行记录','运行一次计划后，可在这里查看结果和步骤证据。']}
 const [title,description]=messages[i]
 board.innerHTML='<div class="empty-view">'+icon(i===4?'clock':'folder')+'<h3>'+title+'</h3><p>'+description+'</p>'+(i===2?btn('选择用例','show(1)'):'')+'</div>'
 return
}
 if(current.children)head='归属 '+head
 board.innerHTML='<table><thead><tr>'+join(head.split(' '),x=>'<th>'+x+'</th>')+'</tr></thead><tbody>'+join(list,(x,k)=>!include(x,k)?'':'<tr>'+(current.children?'<td>'+label(owner(x,k))+'</td>':'')+join(fn(x,k),a=>'<td>'+a+'</td>')+'</tr>')+'</tbody></table>'
 }
 if(i===0)table('需求 版本 负责人 关联用例 可用且自动执行 操作',needs,(n,k)=>{
 const matches=data.filter((d,j)=>!d[10]&&visible(own(j))&&links[j].includes(k)),total=matches.length
 const eligible=matches.filter(d=>!d[7]&&meta(d).mode==='AI').length
 return [esc(n),esc(info[k].ver),esc(info[k].owner),total?btn(total+' 条','filtered('+k+')'):'<i>待补充</i>',eligible+' / '+total,btn('详情','requirement('+k+')')+' '+(info[k].retired?'<small>已废弃</small>':btn('新建用例','fromRequirement('+k+')'))]
 })
 if(i===0&&needs.length){
  const targets=needs.map((_,k)=>k).filter(k=>!info[k].retired&&(!current.children||scope<0||info[k].scope===scope))
  const covered=new Set(),automated=new Set()
  data.forEach((d,j)=>{if(!d[7]&&!d[10]&&visible(own(j)))for(const n of links[j]){covered.add(n);if(meta(d).mode==='AI')automated.add(n)}})
  const hits=targets.filter(n=>covered.has(n)).length
  const summary=document.createElement('p')
  summary.textContent='有效需求 '+targets.length+'　可用用例覆盖 '+hits+' / '+targets.length+(targets.length?'（'+Math.round(hits*100/targets.length)+'%）':'')+'　自动化覆盖 '+targets.filter(n=>automated.has(n)).length+'　未覆盖 '+(targets.length-hits)
  board.prepend(summary)
 }
 if(i===2)table('套件名称 用例数 用例范围 操作',suites,(x,k)=>[esc(x.name)+(x.versions?.some((v,j)=>v!==meta(data[x.ids[j]]).v)?'<small>用例已更新</small>':''),x.ids.length,x.ids.map(idOf).join(' · '),btn('编辑','editSuite('+k+')')+' '+(x.archived?'<small>已归档</small>':btn('创建计划','makePlan('+k+')'))+btn('复制','suiteAction('+k+',1)')+btn(x.archived?'恢复':'归档','suiteAction('+k+',2)')+btn('删除','suiteAction('+k+',0)')])
 if(i===3)plansView()
 if(i===4)table('时间 计划 用例 平台 来源 结果 证据',logs,x=>[...x.slice(0,6).map(esc),btn('查看详情','evidence('+plans.findIndex(p=>p.uid===x.plan)+','+x.index+')')],'暂无记录。进入 AI 执行并运行本地演练后查看。')
 labelBoardColumns()
}
function labelBoardColumns(){
 const labels=Array.from(board.querySelectorAll('th'),th=>th.textContent)
 for(const row of board.querySelectorAll('tbody tr')){
  Array.from(row.cells).forEach((cell,index)=>cell.dataset.label=labels[index]||'操作')
 }
}
function filtered(k){quick='';modeFilter.value=stateFilter.value="";moduleFilter.value='';group=0;priority.value=q.value='';req.value=k;toggleFilters(true);show(1)}
function form(title,html,save,label='保存'){
 openPanel(title,'<form>'+html+'<p class="warn"></p><button class="blue">'+label+'</button></form>')
 panel.querySelector('form').onsubmit=e=>{
 e.preventDefault()
 let f=new FormData(e.target),err=save(key=>String(f.get(key)??'').trim(),key=>f.getAll(key).map(Number))
 if(err)panel.querySelector('.warn').textContent=err
 else{panel.close();show(pageIndex);if(pageIndex===3)runView(0)}
 }
}
function field(label,key,value='',required=true,type='text'){
 return '<label>'+label+'<input type="'+type+'" name="'+key+'" value="'+esc(value)+'" '+(required?'required':'')+'></label>'
}
function requirement(k=needs.length){
 const original=JSON.stringify([needs[k],current.info[k]])
 let x=current.info[k]||{},id=prefix+'R'+String(k+1).padStart(2,'0')
 let at=x.scope??scope
const related=data.flatMap((d,i)=>!d[10]&&links[i].includes(k)?[i]:[])
 const coverage=related.length?'<h3>关联用例与最近结果</h3>'+join(related,i=>{
  const l=current.logs.find(l=>l[2].startsWith(idOf(i)+' '))
  return '<p>'+esc(idOf(i)+' · '+data[i][1]+' · '+(l?l[4]+' / '+l[5]:'未执行'))+'</p>'
 }):''
 form(needs[k]?'编辑需求':'新建需求',coverage+'<label>需求状态<select name="retired"><option value="">有效</option><option value="yes" '+(x.retired?'selected':'')+'>已废弃</option></select></label><small>修改或废弃后，关联的可用用例将转为待评审。</small>'+(current.children&&k===needs.length&&scope<0?'<label>需求归属 <select name="area">'+join(current.children,(n,i)=>'<option value="'+i+'">'+(i?esc(n):'公共需求')+'</option>')+'</select></label>':'')+field('需求名称','title',needs[k]?.slice(id.length+1))+field('版本','ver',x.ver||version)+field('负责人','owner',x.owner||actor)+field('任务编号（选填）','task',x.task,false)+'需求描述<textarea name="body">'+esc(x.body||'')+'</textarea>验收标准<textarea name="criteria">'+esc(x.criteria||'')+'</textarea>',get=>{
 if(!can('edit'))return '仅有查看权限'
 if(!get('title'))return '请填写需求名称'
 needs[k]=id+' '+get('title');current.info[k]=Object.fromEntries(['ver','owner','task','body','criteria'].map(a=>[a,get(a)]));current.info[k].scope=at<0?+get("area"):at
 if(get('retired'))current.info[k].retired=true
 if(x.ver&&JSON.stringify([needs[k],current.info[k]])!==original){
  data.forEach((d,i)=>{if(!d[10]&&!d[7]&&links[i].includes(k))changeCase(i,'需求变更',row=>row[7]='待评审',id)})
 }
 refreshNeeds()
 })
 if(!can('edit')||current.archivedChildren?.includes(scope))for(const el of panel.querySelector('form').elements)el.disabled=true
}
function makeSuite(ids=[],k=current.suites.length){
 let old=current.suites[k],at=old?.scope??scope;ids=old?.ids||ids
 form(old?'编辑套件':'新建套件',field('套件名称','title',old?.name)+'<fieldset><legend>可用用例 · 拖动调整执行顺序</legend>'+join([...ids,...data.map((_,i)=>i).filter(i=>!ids.includes(i))],i=>data[i][7]||data[i][10]||!visible(own(i),at)?'':check('ids',i,(current.children?.[own(i)]||project.value)+' · '+idOf(i)+' · '+data[i][8]+' · '+data[i][1],ids.includes(i)))+'</fieldset>',(get,all)=>{
 let ids=all('ids');if(!ids.length||!get('title'))return '请填写名称并选择用例'
 current.suites[k]={...old,scope:at,name:get('title'),ids,versions:ids.map(i=>meta(data[i]).v)};selected.clear();pageIndex=2
 })
 let source
 for(const input of panel.querySelectorAll('[name=ids]')){
  const row=input.closest('label')
  row.draggable=true
  row.ondragstart=e=>{source=row;e.dataTransfer.setData('text/plain',input.value)}
  row.ondragover=e=>e.preventDefault()
  row.ondrop=e=>{
   e.preventDefault()
   if(!source||row===source)return
   if(e.clientY<row.getBoundingClientRect().top+row.offsetHeight/2)row.before(source)
   else row.after(source)
  }
 }
}
function makePlan(k=current.suites.findIndex(x=>!current.children||scope<0||x.scope===scope)){
 const platforms=platformsFor()
 if(!current.suites.some(x=>!x.archived&&visible(x.scope)))return openPanel('暂无套件','先在用例库勾选用例并创建执行套件。')
 const target=scope<0&&current.children?current.suites[k]?.scope??-1:scope
 form('新建 AI 执行计划',field('计划名称','title',project.value+' '+version+' 回归测试')+
 '<div class="cols">'+field('版本','ver',version)+field('轮次','round','第一轮')+'</div>'+
 (current.children&&scope<0?'<label>计划归属<select name="area">'+join(['全项目',...current.children],(v,i)=>'<option value="'+(i-1)+'" '+(i-1===target?'selected':'')+'>'+esc(v)+'</option>')+'</select></label>':'')+
 '<div class="cols"><label>目标环境<select name="env"><option>集成测试</option><option>预发布</option></select></label>'+field('复核人','owner',actor)+'</div>'+field('版本构建号','build',version+'-test.1')+field('任务编号（选填）','task','',false)+
 '<fieldset><legend>执行套件 · 按用例和平台去重</legend>'+join(current.suites,(s,i)=>s.archived||!visible(s.scope)?'':check('suite',i,(current.children?(s.scope<0?'全项目':current.children[s.scope])+' / ':'')+s.name+' · '+s.ids.length+' 条',i===k))+'</fieldset><div class="checks">'+join(platforms,(v,i)=>check('platform',i,v,!i))+'</div><p>创建时保存用例版本、操作、断言与需求。自动化执行器尚未连接，可导出任务或本地演练。</p>',(get,all)=>{
 const suites=all('suite').map(i=>current.suites[i]),area=current.children&&scope<0?+get('area'):scope
 if(!get('title')||!get('owner')||!get('build')||!get('ver')||!get('round'))return '请补齐计划信息。'
 if(suites.some(s=>!visible(s.scope,area)))return '所选套件跨子项目，请将计划归属切换为全项目。'
 const ids=[...new Set(suites.flatMap(s=>s.ids))]
 if(ids.some(i=>data[i][7]||data[i][10]))return '套件包含非可用状态或已回收的用例，请先更新套件。'
 const items=all('platform').flatMap(i=>ids.map(j=>snapshot(j,platforms[i])))
 if(!items.length)return '请至少选择一个套件和一个平台'
 addPlan({scope:area,...Object.fromEntries(['title','ver','owner','build','env','round','task'].map(a=>[a,get(a)])),items,suites:suites.map(s=>s.name)});pageIndex=3
 },'创建并检查')
}
function snapshot(j,platform){
 return executionItem(spec(j),platform)
}
function executionItem(c,platform){
 return {c,platform,result:'',trace:[],reason:executionReason(c,platform)}
}
function addPlan(plan){
 plan.project=project.value
 plan.cfg=structuredClone(plan.cfg||defaults(plan));plan.temp=[];plan.cleanupStatus='';plan.uid=createClientUuid();plan.status='待演练';plan.created=new Date().toLocaleString()
 current.plans.unshift(plan)
}
function stats(x){
 let n=s=>x.items.filter(y=>y.result===s).length
 return {ok:n('通过'),fail:n('失败'),blocked:n('阻塞'),left:n(''),done:x.items.length-n('')}
}
function defaults(x){
 const targets=[...new Set(x.items.map(y=>y.platform))]
 return {target:targets.some(t=>['Chrome','Edge'].includes(t))?'https://qa.example.invalid':'测试应用 · '+x.project,account:'qa-reader',runner:targets.join(' / ')+' · 本地模拟',online:true,timeout:300,limit:40,budget:5,chain:false,cleanup:true,protect:true,targets}
}
const toolsList=['环境与设备','执行器','安全策略','依赖与清理']
function config(k,t=0){
 const x=current.plans[k],c=x.cfg,lock=!!x.source
 const number=(name,title,v)=>'<label>'+title+'<input type="number" required min="1" max="99999" name="'+name+'" value="'+esc(v)+'"></label>'
 const toggle=(n,title)=>'<label><input type="checkbox" name="'+n+'" '+(c[n]?'checked':'')+'>'+title+'</label>'
 const sections=[
 '<p>'+esc(x.env+' · '+x.build+' · '+c.targets.join(' / '))+'</p>'+field('测试站点或应用包名','target',c.target)+field('测试账号引用（不填写密码）','account',c.account)+'<small>仅供演练和任务说明。站点不会被访问。</small>',
 '<div class="agentHead"><strong>'+esc(c.runner)+'</strong><span class="pill">'+(c.online?'模拟空闲':'模拟离线')+'</span></div>'+field('执行器名称','runner',c.runner)+toggle('online','模拟执行器在线')+'<p>适配平台　'+esc(c.targets.join('、'))+'<br>并发上限　1 个计划<br>心跳　未连接真实服务</p>',
 '<p>仅测试环境 · 禁止生产操作 · 不自动重试不确定结果</p>'+number('timeout','计划超时（秒）',c.timeout)+number('limit','每条用例最多步骤',c.limit)+number('budget','模型费用预算（元，仅导出）',c.budget)+toggle('protect','删除、支付、发布等高风险操作需复核')+'<small>演练按操作文本提示风险。真实环境白名单、预算和权限需执行器强制校验。</small>',
 toggle('chain','按平台串行依赖上一条用例')+'<p>开启后，上一步通过才继续，示例数据 ID 会传给下一条。关闭时按独立用例运行。</p>'+toggle('cleanup','结束或停止时清理本次模拟数据')+'<h3>运行顺序</h3>'+join(x.items,(y,j)=>'<p>'+(j+1)+'　'+esc(y.platform+' · '+y.c.title)+'</p>')]
 openPanel(toolsList[t],'<nav>'+join(toolsList,(n,i)=>btn(n,'config('+k+','+i+')'))+'</nav><form><fieldset '+(lock?'disabled':'')+'>'+sections[t]+'</fieldset><p class="warn"></p>'+(lock?'<small>运行配置已冻结。复跑时可以调整。</small>':'<button class="blue">保存配置</button>')+'</form>')
 const f=panel.querySelector('form')
 if(f.elements.protect)f.elements.protect.disabled=true
 f.onsubmit=e=>{
 e.preventDefault();if(lock)return
 const next={...c}
 for(const el of f.elements){
 if(!el.name||el.disabled)continue
 if(!el.value.trim()){
  f.querySelector('.warn').textContent='请填写完整的运行配置，内容不能全为空格。'
  el.focus()
  return
 }
 next[el.name]=el.type==='number'?+el.value:el.type==='checkbox'?el.checked:el.value.trim()
 }
 if(Object.keys(next).some(key=>next[key]!==c[key])){
  x.uid=createClientUuid()
  x.cfg=next
  for(const y of x.items)y.reason=executionReason(y.c,y.platform)
 }
 panel.close();show(3);runView(k)
 }
}
function gate(x,y){
 if(!x.cfg.online)return '执行器离线'
 if(y.c.steps.length>x.cfg.limit)return '超过步骤上限'
 return y.reason
}
function report(k){
 const x=current.plans[k],s=stats(x),all=x.items.length,modules=[...new Set(x.items.map(y=>y.c.module))]
 const previous=current.plans.find(a=>a.uid===x.parent)
 const pct=n=>Math.round(n/all*100)+'%'
 const summary={plan:x.title,source:x.source||'未运行',status:x.status,items:all,passed:s.ok,failed:s.fail,blocked:s.blocked,pending:s.left,details:x.items.map(y=>({id:y.c.id,platform:y.platform,module:y.c.module,requirements:y.c.requirements,result:y.result,note:y.note,trace:y.trace}))}
 openPanel('自动化测试报告','<div class="agentHead"><strong>'+esc(x.title)+'</strong><span class="pill">'+esc(summary.source)+' · '+esc(x.status)+'</span></div><div class="metrics">'+join([['总执行项',all],['通过占比',pct(s.ok)],['失败',s.fail],['阻塞',s.blocked],['未执行',s.left]],a=>'<div><small>'+a[0]+'</small><strong>'+a[1]+'</strong></div>')+'</div><p>以全部执行项为分母。已关联需求 '+new Set(x.items.flatMap(y=>y.c.requirements)).size+' 条。'+(previous?'上一轮失败 '+stats(previous).fail+' 项。':'')+'</p><h3>模块结果</h3>'+join(modules,m=>{const list=x.items.filter(y=>y.c.module===m);return '<p>'+esc(m)+'　'+list.filter(y=>y.result==='通过').length+' / '+list.length+' 通过</p>'})+'<h3>异常与证据</h3>'+join(x.items,(y,j)=>y.result&&y.result!=='通过'?'<p>'+btn(esc(y.c.id+' · '+y.result),'evidence('+k+','+j+')')+' '+esc(y.note)+'</p>':'')+'<p>'+esc(x.cleanupStatus||'没有本地清理记录')+'</p><button id="saveSummary">导出报告 JSON</button>')
 root.getElementById('saveSummary').onclick=()=>downloadFile('report-'+x.uid+'.json',JSON.stringify(summary,null,2))
}
function finishLocal(x){
 x.cleanupStatus=x.cfg.cleanup?'模拟数据已清理':'模拟数据保留至刷新'
 if(x.cfg.cleanup)x.temp=[]
}
function quickConfig(k){
 const x=current.plans[k]
 return '<div class="quick">'+join([x.env,x.cfg.online?x.cfg.runner:'模拟离线',x.cfg.limit+' 步 / '+x.cfg.timeout+' 秒',x.cfg.chain?'串行依赖':'独立运行'],(v,i)=>'<button data-click="config('+k+','+i+')"><small>'+toolsList[i]+'　›</small><strong>'+esc(v)+'</strong></button>')+'</div>'
}
function plansView(){
 board.innerHTML='<div class="agentHead"><div><strong>AI 自动化执行</strong><p>冻结用例版本，检查适用平台与执行方式，按步骤核对预期结果。</p></div><span class="pill">执行器未连接 · 本地演练</span></div>'+
 join(current.plans,(x,k)=>{
 if(scope>=0&&x.scope!==scope)return ''
 const s=stats(x)
 return '<div class="runCard"><div><strong>'+esc(x.title)+'</strong>　<small>'+esc(x.round)+'</small><p>'+label(x.scope)+'　/　'+esc(x.env+' · '+x.build+' · '+x.items.length+' 项')+'</p></div><div><progress value="'+s.done+'" max="'+x.items.length+'"></progress>　'+s.done+'/'+x.items.length+'<p>通过 '+s.ok+'　失败 '+s.fail+'　阻塞 '+s.blocked+'</p></div><div>'+esc(x.status)+'<p>'+(x.source||'未运行')+'</p></div>'+btn('查看计划','runView('+k+')')+'</div>'
 })+(!current.plans.some(x=>scope<0||x.scope===scope)?'<p>当前范围暂无计划。可从执行套件创建。</p>':'')
}
function runView(k){
 const x=current.plans[k],s=stats(x),running=x.status==='演练中',fresh=!x.source
 board.dataset.view=x.uid
 const eligible=x.items.filter(y=>!gate(x,y)).length
 board.innerHTML='<nav>'+btn('‹ 全部计划','show(3)')+btn('测试报告','report('+k+')')+'<span class="space"></span><small>'+esc(x.created)+'</small></nav>'+
 '<div class="agentHead"><div><strong>'+esc(x.title)+'</strong><p>'+label(x.scope)+'　/　'+esc([x.build,x.env,x.round,'复核人 '+x.owner].join(' · '))+'</p><small>'+esc(x.suites.join('、'))+'</small></div><span class="pill">'+esc(x.status)+' · '+esc(x.source||'未连接执行器')+'</span></div>'+
 quickConfig(k)+'<div class="metrics">'+join([['执行项',x.items.length],['检查通过',eligible],[x.source==='外部回传'?'回传通过':'模拟通过',s.ok],['断言失败',s.fail],['阻塞',s.blocked]],a=>'<div><small>'+a[0]+'</small><strong>'+a[1]+'</strong></div>')+'</div>'+
 '<nav>'+btn('导出 AI 任务','dispatchFile('+k+')')+(fresh&&eligible?btn('导入执行结果','readResult('+k+')'):'')+(fresh&&x.items.some(y=>y.reason==='需确认')?btn('复核运行范围','approveItems('+k+')'):'')+'<span class="space"></span>'+
 (running?btn('停止演练','stopRun('+k+')'):fresh?'<select id="scenario"><option>全部匹配</option><option>首条断言失败</option><option>环境不可用</option></select><button class="blue" data-click="simulate('+k+')">▷ 串行演练</button>':s.fail+s.blocked+s.left?btn(x.cfg.chain?'整链复跑':'创建复跑计划','retryRun('+k+')'):'')+'</nav>'+
 '<p class="note">'+(x.source==='外部回传'?'结果由文件导入，仅检查格式与计划匹配，未独立验证来源。':'本地演练使用模拟观察值，不调用模型、不操作真实设备。结果仅用于检查流程。')+'</p>'+
 '<table><thead><tr><th>用例与版本</th><th>模块</th><th>平台</th><th>运行检查</th><th>执行结果</th><th></th></tr></thead><tbody>'+
 join(x.items,(y,j)=>'<tr><td>'+esc(y.c.title)+'<small>'+esc(y.c.id)+' · v'+esc(y.c.version)+'</small></td><td>'+esc(y.c.module)+'</td><td>'+esc(y.platform)+'</td><td>'+esc(gate(x,y)||'就绪')+'</td><td>'+esc(y.result||'未执行')+'</td><td>'+btn('步骤与证据','evidence('+k+','+j+')')+'</td></tr>')+'</tbody></table>'
 labelBoardColumns()
}
function caseDifference(p){
 const i=data.findIndex((_,n)=>idOf(n)===p.id)
 if(i<0)return '原用例已不可用'
 const before=displayFields(p),now=displayFields(spec(i))
 const changes=[...new Set([...Object.keys(before),...Object.keys(now)])].filter(key=>before[key]!==now[key])
 return '执行时 v'+p.version+' · 当前 v'+meta(data[i]).v+(changes.length?' · 变化字段 '+esc(changes.join('、')):' · 内容一致')
}
function evidence(k,j){
 const x=current.plans[k],y=x.items[j],p=y.c
 openPanel(p.title,'<div class="agentHead"><strong>'+esc(y.result||'未运行')+'</strong><small>'+esc(y.elapsed??'暂无耗时记录')+'</small></div><p>'+esc(y.inputId?'输入数据 '+y.inputId:'')+' '+esc(y.outputId?'输出数据 '+y.outputId:'')+'</p><small>'+esc([p.id,'v'+p.version,y.platform,x.source||'待执行'].join(' · '))+'</small><p>'+caseDifference(p)+'</p><p>关联需求　'+esc(p.requirements.join('、')||'无')+'</p><p>前置条件　'+esc(p.precondition||'无')+'</p><p>数据标识　'+esc(p.fixture||'无')+'</p>'+join(p.steps,(z,i)=>'<h3>'+ (i+1)+'　'+esc(z.action)+'</h3><p>预期　'+esc(z.expected)+'</p><p>观察记录　'+esc(y.trace[i]?.actual||'无记录')+'</p>')+'<p>'+esc(y.note||y.reason||'尚无结果')+'</p><h3>运行日志</h3><p>'+esc((y.events||[]).join('\n')||'暂无本地日志')+'</p><small>未连接设备，暂无真实截图与录像。</small>')
}
function dispatchFile(k){
 const x=current.plans[k]
 const tasks=x.items.filter(y=>!gate(x,y)).map(y=>({...y.c,platform:y.platform,taskId:[x.uid,y.c.id,y.platform].join('/')}))
 if(!tasks.length)return openPanel('暂无可导出任务','请先检查平台适用性、人工执行及复核项。')
 downloadFile('Horizon-'+x.uid+'.json',JSON.stringify({schema:'horizon.test-plan.v1',planId:x.uid,project:x.project,title:x.title,version:x.ver,build:x.build,environment:x.env,configuration:x.cfg,round:x.round,reviewer:x.owner,task:x.task,tasks,excluded:x.items.filter(y=>gate(x,y)).map(y=>({caseId:y.c.id,platform:y.platform,reason:gate(x,y)}))},null,2))
}
function readResult(k){
 const x=current.plans[k],tasks=x.items.filter(y=>!gate(x,y))
 const sample={planId:x.uid,results:tasks.map(y=>({taskId:[x.uid,y.c.id,y.platform].join('/'),caseVersion:y.c.version,result:'',observations:y.c.steps.map(()=>''),note:''}))}
 openPanel('导入外部执行结果','<p>仅接收本计划已就绪任务的完整 JSON 回传。result 填写通过、失败或阻塞；通过需提供每步观察值，失败与阻塞需填写 note。只导入可信文件。</p><button id="format">下载空白回传模板</button><input type="file" id="reportFile" accept=".json"><p class="warn"></p><button id="applyReport" class="blue" disabled>确认导入</button>')
 const file=panel.querySelector('#reportFile'),save=panel.querySelector('#applyReport'),msg=panel.querySelector('.warn')
 panel.querySelector('#format').onclick=()=>downloadFile('results-'+x.uid+'.json',JSON.stringify(sample,null,2))
 let seq=0
 file.onchange=async()=>{
 const id=++seq;save.disabled=true;msg.textContent=''
 try{
 if(!file.files[0]||file.files[0].size>5242880)throw Error()
 const incoming=JSON.parse(await file.files[0].text())
 if(seq!==id)return
 if(incoming.planId!==x.uid||!Array.isArray(incoming.results)||incoming.results.length!==tasks.length)throw Error()
 const map=new Map(incoming.results.map(y=>[y.taskId,y]))
 const values=sample.results.map(t=>{
 const r=map.get(t.taskId)
 if(!r||r.caseVersion!==t.caseVersion||!['通过','失败','阻塞'].includes(r.result)||!Array.isArray(r.observations)||r.observations.length>t.observations.length||r.observations.some(a=>typeof a!=='string')||typeof r.note!=='string'||(r.result==='通过'?(r.observations.length!==t.observations.length||r.observations.some(a=>!a.trim())):!r.note.trim()))throw Error()
 return r
 })
 let cursor=0
 const results=x.items.map(y=>{
  const reason=gate(x,y)
  const value=reason?{result:'阻塞',observations:[],note:reason}:values[cursor++]
  return {...value,platform:y.platform}
 })
 if(x.cfg.chain&&hasChainConflict(results)){
  msg.textContent='无法导入，同一平台的前置用例未通过，后续用例必须为阻塞。未改动任何记录。'
  return
 }
 msg.textContent='匹配 '+values.length+' 项，其中通过 '+values.filter(r=>r.result==='通过').length+' 项。确认后冻结本轮。'
 save.disabled=false;save.onclick=()=>{
 if(x.source||id!==seq||current.plans[k]!==x)return
 x.source='外部回传'
 x.items.forEach((y,j)=>{
 const v=results[j]
 y.result=v.result;y.trace=v.observations.map(actual=>({actual}));y.note=v.note
 recordLog(current,x,y,j)
 })
 const s=stats(x);x.status=s.blocked?'存在阻塞':s.fail?'存在失败':'回传通过'
 panel.close();runView(k)
 }
 }catch{if(id===seq)msg.textContent='无法导入，请核对计划 ID、任务、版本、结果与观察值。未改动任何记录。'}
 }
}
function recordLog(app,x,y,j){
 app.logs.unshift(Object.assign([new Date().toLocaleString(),x.title+' · '+x.round,y.c.id+' '+y.c.module+' / '+y.c.title,y.platform,x.source,y.result],{scope:x.scope,plan:x.uid,index:j}))
}
function approveItems(k){
 const x=current.plans[k]
 openPanel('确认 AI 执行范围','<p>逐条勾选已复核的执行项。确认只对本计划有效。</p>'+join(x.items,(y,j)=>y.reason==='需确认'?check('approve',j,y.platform+' · '+y.c.title,false):'')+btn('确认所选','approveSelected('+k+')'))
}
function approveSelected(k){
 const x=current.plans[k]
 if(!x.source)panel.querySelectorAll('input:checked').forEach(n=>{x.items[n.value].reason=''})
 panel.close();runView(k)
}
let activeRun=null
function stopRun(k){const x=current.plans[k];if(activeRun===x){activeRun=null;finishLocal(x);x.status='已停止';persist();runView(k)}}
async function simulate(k){
 const x=current.plans[k],app=current,scenario=root.getElementById('scenario').value
 if(activeRun)return openPanel('已有演练正在运行','请等待当前演练结束。')
 if(x.source)return
 x.source='本地模拟';x.status='演练中';activeRun=x
 const update=()=>{if(app===current&&pageIndex===3&&board.dataset.view===x.uid)runView(current.plans.indexOf(x))}
 let first=true;const started=performance.now(),last=new Map()
 update()
 for(let j=0;j<x.items.length;j++){
 const y=x.items[j]
 if(j%Math.max(1,Math.ceil(x.items.length/20))===0){await new Promise(r=>setTimeout(r,220));if(activeRun!==x)return}
 const prev=last.get(y.platform)
 y.events=['检查执行器 · '+x.cfg.runner,'测试环境 · '+x.env]
 if(x.cfg.chain&&prev?.result==='通过')y.inputId=prev.outputId
 y.note=gate(x,y)||(performance.now()-started>x.cfg.timeout*1000?'计划超时':x.cfg.chain&&prev&&prev.result!=='通过'?'前置用例未通过':'')||(scenario==='环境不可用'?'测试环境未就绪':'')
 if(y.note)y.result='阻塞'
 else{
 for(const step of y.c.steps){
 const actual=first&&scenario==='首条断言失败'?'模拟页面未出现预期状态':step.expected
 first=false;y.trace.push({actual,expected:step.expected})
 if(actual!==step.expected){y.result='失败';y.note='第 '+y.trace.length+' 步断言不匹配';break}
 }
 if(!y.result)y.result='通过'
 }
 if(y.result==='通过'){y.outputId='DEMO-'+(j+1);x.temp.push(y.outputId)}
 y.elapsed='演练累计 '+Math.round(performance.now()-started)+' ms'
 y.events.push(y.result+' '+y.note);last.set(y.platform,y)
 recordLog(app,x,y,j)
 if(x.items.length<=20||j%Math.ceil(x.items.length/20)===0)update()
 }
 activeRun=null;finishLocal(x)
 const s=stats(x);x.status=s.blocked?'存在阻塞':s.fail?'存在失败':'演练通过';update();persist(app)
 if(app===current&&pageIndex===4)show(4)
}
function retryRun(k){
 const x=current.plans[k]
 const items=x.items.filter(y=>x.cfg.chain||y.result!=='通过').map(y=>executionItem(y.c,y.platform))
 addPlan({...x,source:'',round:'复跑 '+(current.plans.length+1),parent:x.uid,items})
 show(3)
 persist()
 runView(0)
}
const columns=['用例标题','优先级','前置条件','操作步骤','预期结果','需求编号','所属模块','执行方式','适用平台','测试数据标识']
function csvRows(text){
 const out=[];let row=[],v='',quoted=false
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(c==='"'){
   if(quoted&&text[i+1]==='"'){v+='"';i++}else quoted=!quoted
  }else if(!quoted&&',\r\n'.includes(c)){
   row.push(v);v=''
   if(c!==','){out.push(row);row=[];if(c==='\r'&&text[i+1]==='\n')i++}
  }else v+=c
 }
 if(quoted)throw Error('CSV 引号未闭合')
 out.push([...row,v]);return out
}
async function excelRows(buf){
 const view=new DataView(buf),u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true)
 const decode=b=>new TextDecoder().decode(b)
 const fail=()=>{throw Error('无法读取此工作簿，请使用未加密的标准 XLSX 或另存为 UTF-8 CSV')}
 let end=buf.byteLength-22
 while(end>=0&&u32(end)!==0x06054b50)end--
 if(end<0||u16(end+10)>1500)fail()
 let pos=u32(end+16),left=16000000
 const entries=new Map()
 for(let i=0;i<u16(end+10);i++){
  if(u32(pos)!==0x02014b50)fail()
  const length=u16(pos+28)
  entries.set(decode(new Uint8Array(buf,pos+46,length)),pos)
  pos+=46+length+u16(pos+30)+u16(pos+32)
 }
 async function xml(name){
  const n=entries.get(name)
  if(n===undefined||u16(n+8)&1)fail()
  const loc=u32(n+42),method=u16(n+10)
  const bytes=new Uint8Array(buf,loc+30+u16(loc+26)+u16(loc+28),u32(n+20))
  if(![0,8].includes(method))fail()
  let stream=new Blob([bytes]).stream()
  if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'))
  const reader=stream.getReader(),parts=[]
  for(;;){
   let {done,value}=await reader.read();if(done)break
   if((left-=value.length)<0){await reader.cancel();fail()}
   parts.push(value)
  }
  const txt=await new Blob(parts).text()
  if(/<!DOCTYPE/i.test(txt))fail()
  const doc=new DOMParser().parseFromString(txt,'application/xml')
  if(doc.querySelector('parsererror'))fail()
  return doc
 }
 const sheet=(await xml('xl/workbook.xml')).querySelector('sheet')
 const rel=(await xml('xl/_rels/workbook.xml.rels')).querySelectorAll('Relationship')
 const target=[...rel].find(r=>r.getAttribute('Id')===sheet?.getAttribute('r:id'))?.getAttribute('Target')
 if(!target)fail()
 const texts=x=>[...x.querySelectorAll('t')].map(t=>t.textContent).join('')
 const shared=entries.has('xl/sharedStrings.xml')?[...(await xml('xl/sharedStrings.xml')).querySelectorAll('si')].map(texts):[]
 const doc=await xml(target.startsWith('/')?target.slice(1):'xl/'+target)
 return [...doc.querySelectorAll('sheetData row')].map(r=>{
  let cells=[]
  for(const c of r.querySelectorAll('c')){
   let col=0
   for(const ch of c.getAttribute('r').match(/^[A-Z]+/)[0])col=col*26+ch.charCodeAt(0)-64
   if(col>100)continue
   if(c.querySelector('f'))throw Error('请将公式粘贴为值后再导入')
   const v=c.querySelector('v')?.textContent||'',type=c.getAttribute('t')
   cells[col-1]=type==='s'?shared[+v]:type==='inlineStr'?texts(c):v
  }
  cells.line=r.getAttribute('r');return cells
 })
}
function importCases(){
 const allowed=groups.map((g,i)=>i&&(!current.children||scope<0||current.dirs[i]===scope)?'<option value="'+i+'" '+(i===group?'selected':'')+'>'+ (current.children?label(current.dirs[i])+' / ':'')+esc(g)+'</option>':'').join('')
 openPanel('批量导入用例','<div id="upload"><nav>导入到 <select id="destination">'+allowed+'</select><span class="space"></span><button id="template">下载 CSV 模板</button></nav><label id="drop"><input type="file" accept=".csv,.xlsx" id="sourceFile"><strong id="filename">点击选择文件，或拖放到这里</strong><small>Excel (.xlsx) 首张工作表或 UTF-8 CSV · 5 MB 以内 · 最多 1000 条</small></label><p>必填：用例标题、所属模块、操作步骤、预期结果。优先级默认 P1，需求编号与平台可用逗号分隔。多步操作和预期分别用 || 分隔，数量须一致。执行方式可填 AI、复核、人工，默认 AI。适用平台：'+esc(platformsFor().join('、'))+'。</p><label>默认模块（仅补充空值或旧模板）<input id="fallbackModule" maxlength="60" placeholder="可选，例如审批流程"></label><small id="matches"></small><p id="summaryText" role="status">按目录、模块、标题匹配，文件内重复行只处理一次。</p><label>重复用例<select id="duplicate"><option value="skip">跳过已有用例</option><option value="update">覆盖内容并保留历史版本</option></select></label><div id="preview"></div><footer><select id="publish"><option value="draft">保存为草稿</option><option value="review">保存为待评审</option><option value="ready">保存为可用</option></select><span class="space"></span><button class="blue" id="commit" disabled>确认导入</button></footer></div>')
 const el=id=>panel.querySelector('#'+id),dest=el('destination'),result=el('summaryText'),save=el('commit'),list=el('preview')
 let raw=[],valid=[],seq=0
 const compatible=()=>needs.map((n,i)=>visible(current.info[i].scope,current.dirs?.[+dest.value])?i:-1).filter(i=>i>=0)
 function review(){
  valid=[];save.disabled=true;list.innerHTML=''
  const reqs=compatible()
  el('matches').textContent='可关联需求：'+(reqs.map(i=>needs[i].split(' ')[0]).join('、')||'暂无，可留空')
  if(!raw.length)return
  const head=raw[0].map(x=>x.trim())
  const rows=raw.slice(1).map((r,k)=>({r,no:r.line||k+2})).filter(x=>x.r.some(c=>c.trim()))
  if(!rows.length||rows.length>1000){result.textContent='请提供 1 至 1000 条用例';return}
  const missing=[0,3,4].filter(i=>!head.includes(columns[i]))
  if(missing.length){result.textContent='缺少表头：'+missing.map(i=>columns[i]).join('、');return}
  const dir=+dest.value
  const key=(t,m)=>JSON.stringify([t.trim().toLowerCase(),m.trim().toLowerCase()])
  const seen=new Set()
  const existing=new Map(data.flatMap((d,i)=>!d[10]&&d[0]===dir?[[key(d[1],d[8]),i]]:[]))
  let html='<table><thead><tr><th>行</th><th>标题</th><th>所属模块</th><th>检查结果</th></tr></thead><tbody>'
  for(const {r,no} of rows){
   let [t,p,c,s,e,ids,m,mode,os,fixture]=columns.map(n=>(r[head.indexOf(n)]||'').trim())
   m=m||el('fallbackModule').value.trim();p=p.toUpperCase()||'P1'
   const refs=[...new Set(ids.split(/[,，;；、\s]+/).filter(Boolean).map(x=>x.toUpperCase()))]
   const indexes=refs.map(x=>reqs.find(i=>needs[i].split(' ')[0].toUpperCase()===x))
   mode=mode||'AI'
   const platforms=os?[...new Set(os.split(/[,，、;；]+/).map(z=>z.trim()))]:platformsFor()
   const actions=s.split('||').map(z=>z.trim()),expected=e.split('||').map(z=>z.trim())
   const steps=actions.map((v,j)=>[v,expected[j]])
   const match=existing.get(key(t,m))
   let err=!['AI','复核','人工'].includes(mode)?'执行方式仅限 AI、复核、人工':platforms.some(v=>!platformsFor().includes(v))?'适用平台无效':actions.length!==expected.length||steps.some(z=>!z[0]||!z[1])?'步骤与预期须一一对应':!m?'缺少所属模块':m.length>60?'模块名超过 60 字':!t||!s||!e?'缺少必填内容':!/^P[0123]$/.test(p)?'优先级限 P0、P1、P2、P3':indexes.includes(undefined)?'需求不存在或不在当前范围':seen.has(key(t,m))?'文件内重复':match!==undefined&&el('duplicate').value==='skip'?'已有用例，跳过':''
   if(!err){valid.push({match,d:[dir,t,p,actor,c,steps[0][0],steps[0][1]],m,indexes,no,config:{v:1,history:[],steps,platforms,fixture,mode}});seen.add(key(t,m))}
   html+='<tr><td>'+esc(no)+'</td><td>'+esc(t||'—')+'</td><td>'+esc(m||'—')+'</td><td class="'+(err?'err':'ok')+'">'+(err||(match===undefined?'新增 · ':'更新 · ')+mode+' · '+steps.length+' 步 · '+indexes.length+' 个需求')+'</td></tr>'
  }
  list.innerHTML=html+'</tbody></table>';result.textContent='共 '+rows.length+' 条　可导入 '+valid.length+' 条　跳过 '+(rows.length-valid.length)+' 条'
  save.disabled=!valid.length;save.textContent='确认导入 '+valid.length+' 条'
 }
 async function read(file){
  if(!file)return
  const ticket=++seq
  raw=[];review();save.textContent='确认导入';result.textContent='正在检查文件…';el('filename').textContent=file.name
  try{
   if(file.size>5242880||!/\.(csv|xlsx)$/i.test(file.name))throw Error('请选择不超过 5 MB 的 CSV 或 XLSX 文件')
   let buf=await file.arrayBuffer()
   const parsed=/\.csv$/i.test(file.name)?csvRows(new TextDecoder('utf-8',{fatal:true}).decode(buf)):await excelRows(buf)
   if(seq!==ticket)return
   if(!parsed.length)throw Error('工作表为空')
   raw=parsed;review()
  }catch(e){if(ticket===seq)result.textContent=e.constructor===Error?e.message:'读取失败，请检查文件格式或使用 UTF-8 CSV'}
 }
 el('template').onclick=()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(['\ufeff'+columns.join(',')+'\r\n示例用例（请替换）,P1,已登录,打开首页||进入消息中心,显示工作台||显示消息列表,,工作台,AI,,\r\n'],{type:'text/csv;charset=utf-8'}))
  a.download='Horizon-用例导入模板.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }
 el('fallbackModule').oninput=review;el('duplicate').onchange=dest.onchange=review;review()
 el('sourceFile').onchange=e=>{read(e.target.files[0]);e.target.value=''}
 el('drop').ondragover=e=>e.preventDefault()
 el('drop').ondrop=e=>{e.preventDefault();read(e.dataTransfer.files[0])}
 save.onclick=()=>{
  if(!valid.length||!panel.open)return
  save.disabled=true;group=+dest.value
  const draft=el('publish').value==='review'?'待评审':el('publish').value==='draft'
  const batch=createClientUuid().slice(0,8)
  const updates=valid.filter(v=>v.match!==undefined)
  if(updates.length&&!confirm('更新 '+updates.length+' 条已有用例并保留历史版本？')){save.disabled=false;return}
  for(const {match,d,m,indexes,no,config} of valid){
   if(match!==undefined){
    changeCase(match,'导入更新',row=>{
     d[3]=row[3];row.splice(0,10,...d,draft,m,{...config,v:row[9].v});links[match]=indexes
    },'导入批次 '+batch)
    continue
   }
   current.owners?.push(current.dirs[group]);data.push([...d,draft,m,config]);links.push(indexes);logCase(data.length-1,'批量导入',el('filename').textContent+' · 第 '+no+' 行 · 批次 '+batch)
  }
  panel.close();selected.clear();modeFilter.value=stateFilter.value=moduleFilter.value=req.value=priority.value=q.value='';show(1)
  receipt.innerHTML='已导入 '+valid.length+' 条'+(draft==='待评审'?'待评审用例':draft?'草稿':'可用用例')+' · '+esc(dest.selectedOptions[0].text)+'<button data-click="hideReceipt()">关闭</button>'
  receipt.hidden=false
 }
}
if (examples) {
switchProject()
erp.data[4][9]={...meta(erp.data[4]),mode:'复核'}
erp.data[5][9]={...meta(erp.data[5]),mode:'人工'}
erp.data[6][7]='待评审'
erp.suites[3].ids=[0,7]
const demo=auditSnapshot(2)
erp.data[2][9]={...meta(erp.data[2]),v:2}
erp.data[2][11]=[{snap:auditSnapshot(2),action:'编辑用例',actor:'周航',time:'示例 · 12/28 14:20',note:'补充审批状态断言，明确提交后的预期。'},{snap:{...demo,status:'草稿',steps:[{action:'提交采购单',expected:'提交成功'}]},action:'创建用例',actor:'周航',time:'示例 · 12/27 10:15',note:''}]
addPlan({scope:-1,title:'ERPQ7 · 核心链路回归',round:'示例计划',env:'集成测试',build:'3.5-test.1',ver:'3.5',owner:'林悦',task:'',suites:current.suites.slice(0,2).map(s=>s.name),items:[0,1,2,3].map(i=>snapshot(i,'Chrome'))})
projects.forEach((item, i) => { item.name = project.options[i].value; });
show(1);
}

// Keep local examples and drafts separate from similarly named board projects.
function updateProjects(catalog) {
 if(!ready){catalogPending=catalog;return}
 const local = projects.filter(item => !item.catalogId);
 const existing = new Map(projects.filter(item => item.catalogId).map(item => [item.catalogId, item]));
 const updated = catalog.map(({id, name}) => {
  const item = existing.get(id) ?? emptyProject(name, "1.0", "基础功能", ["Chrome","Edge","Android","iOS","Windows","macOS"]);
  item.catalogId = id;
  item.name = name;
  if(!saved.has(keyFor(item)))saved.set(keyFor(item),{revision:0,text:pack(item)})
  return item;
 });
 // Never redirect an open editor or a running simulation into a different project.
 if (current?.catalogId && !updated.includes(current) && (panel.open || current.plans.includes(activeRun))) {
  current.localId="local:"+createClientUuid();delete current.catalogId;
  current.name += "（本地副本）";
  local.push(current);
 }
 projects.splice(0, projects.length, ...local, ...updated);
 const names = new Set(catalog.map(item => item.name));
 project.replaceChildren(...projects.map(item => {
  const name = !item.catalogId && names.has(item.name) ? item.name + "（本地）" : item.name;
  return new Option(name, name);
 }));
 if(!projects.length){
  current=undefined;project.selectedIndex=-1;hub.hidden=true
  root.querySelector('.case-heading').hidden=true
  library.hidden=true;board.hidden=false
  board.innerHTML='<div class="empty-view"><h3>暂无测试项目</h3>'+(can('manage')?btn('新建项目','newProject()'):'请联系管理员创建项目')+'</div>'
  return
 }
 const index = projects.indexOf(current);
 project.selectedIndex = index < 0 ? Math.max(0, projects.indexOf(erp)) : index;
 if (index < 0) switchProject();
 else syncNav();
}

 const actions = {
  more,quickView,changePage,restoreMany,excelExport,restoreVersion,batchEdit,copyAcross,suiteAction,manageTree,toggleHub, chooseParent, navigateScope, show, importCases, batchReady, exportCases, folder,
  filtered, requirement, makePlan, runView, config, report, evidence, dispatchFile, readResult,
  approveItems, approveSelected, simulate, retryRun, stopRun, archiveCase, caseTab,
  switchProject, changeScope, render,
  newProject(){ closeHub(); createProject(); },
  newChild(){ closeHub(); manageChildren(); },
  dismiss(){panel.close();}, hideReceipt(){receipt.hidden=true;},
  selectedSuite(){makeSuite([...selected]);}, resetSelection(){selected.clear();render();},
  selectGroup(i){group=i;render();}, fromRequirement(i){createCase([i]);},
  editSuite(i){makeSuite([],i);}, copyCase(i){editCase(i,[],true);}
 };
 const controller = new AbortController();
 function restrict(){
  if(!ready)return
  const denied=new Set()
  const archived=current?.archivedChildren?.includes(scope)
  if(archived)for(const k of ['importCases','batchReady','selectedSuite','copyCase','archiveCase','editSuite','fromRequirement','suiteAction','restoreVersion','batchEdit','restoreMany','makePlan','simulate','retryRun','folder','copyAcross'])denied.add(k)
  if(!can('edit'))for(const k of ['importCases','batchReady','selectedSuite','copyCase','archiveCase','editSuite','fromRequirement','suiteAction','copyAcross','restoreVersion','batchEdit','restoreMany'])denied.add(k)
  if(!can('manage'))for(const k of ['newProject','newChild','folder','manageTree'])denied.add(k)
  if(!can('execute'))for(const k of ['makePlan','config','readResult','approveItems','approveSelected','simulate','retryRun','stopRun','dispatchFile'])denied.add(k)
  for(const host of [root,pickerRoot])for(const b of host.querySelectorAll('button[data-click]')){
   if(denied.has(b.dataset.click.split('(')[0])){b.disabled=true;b.dataset.restricted='yes'}
   else if(b.dataset.restricted){delete b.dataset.restricted;b.disabled=false}
  }
  action.disabled=archived|| (pageIndex===3?!can('execute'):pageIndex!==4&&!can('edit'))
 }
 const observer=new MutationObserver(restrict)
 observer.observe(root,{childList:true,subtree:true})
 observer.observe(pickerRoot,{childList:true,subtree:true})
 document.addEventListener("click",e=>{if(!e.composedPath().includes(hub))closeHub();},{signal:controller.signal});
 pickerRoot.addEventListener("keydown",e=>{if(e.key==="Escape"&&!pickerEl.hidden){closeHub();trigger.focus();}},{signal:controller.signal});
 function handle(event) {
   const el=event.target.closest("[data-"+event.type+"]");
   if (!el) return;
   const command=el.dataset[event.type];
   if(command==="clearError()"){el.setCustomValidity("");return;}
   const match=/^([a-zA-Z]+)\((-?\d+(?:,-?\d+)*)?\)$/.exec(command);
   if(!match || !Object.hasOwn(actions,match[1]))return;
   actions[match[1]](...(match[2]?match[2].split(",").map(Number):[]));
 }
 for (const event of ["click","change","input"]) root.addEventListener(event,handle,{signal:controller.signal});
 pickerRoot.addEventListener("click",handle,{signal:controller.signal});
 function dispose() {
  activeRun=null;
  observer.disconnect();controller.abort();
  if(panel.open)panel.close();
  pickerRoot.replaceChildren();
  root.replaceChildren();
 }
 if(!examples){
  loadWorkspaces()
  const dirty=()=>queueMicrotask(()=>persist())
  panel.addEventListener('close',dirty,{signal:controller.signal})
  root.addEventListener('submit',dirty,{capture:true,signal:controller.signal})
  window.addEventListener('beforeunload',e=>{
   if(pending.size||failures.size||draftView||activeRun){e.preventDefault();e.returnValue=true}
  },{signal:controller.signal})
 }
 return { updateProjects, dispose };
}
