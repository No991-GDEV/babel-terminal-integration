import {escapeHTML as h,fold} from './core.js';
import {filename} from './terminal-files.js';

const options=(items,selected)=>items.map(c=>`<option value="${h(c.id)}" ${selected===c.id?'selected':''}>${h(c.name)}</option>`).join('');
function lookup(people,value){
 const exact=people.find(p=>p.id===value);
 if(exact)return exact;
 const matches=people.filter(p=>fold(p.name)===fold(value));
 if(matches.length===1)return matches[0];
 if(/^\d+$/.test(value)&&people[Number(value)-1])return people[Number(value)-1];
 throw new Error('Contato indisponível ou ambíguo. Use o número da lista.');
}
function save(view,data){
 const value=structuredClone(data),store=view.store;
 const next=(view.draftWrite||Promise.resolve()).catch(()=>{}).then(()=>store.personal('draft',value));
 view.draftWrite=next;return next;
}
async function send(view,data){
 if(view.sending)return;
 view.sending=true;
 const token=view.sequence;
 try{
  await save(view,data);
  const result=await view.store.send(data);
  if(view.sequence!==token||!view.active)return;
  let feedback=result?.attachmentWarning||'Mensagem enviada.';
  try{await save(view,null);}catch{feedback+=' Não consegui limpar o rascunho.';}
  if(view.sequence!==token||!view.active)return;
  view.message(feedback,!!result?.attachmentWarning);
  if(view.pref.mode==='panel')view.output.insertAdjacentHTML('beforeend','<div class="bt-toolbar"><button data-cmd="mail sent">Ver enviados</button><button data-cmd="mail">Voltar à entrada</button></div>');
 }finally{view.sending=false;}
}

export async function compose(draft=null,to=''){
 const v=this,store=v.store;
 const [contacts,docs,senders]=await Promise.all([store.contacts(),store.list(),store.user.isGM?store.contactCatalog():[]]);
 const data={to:[],subject:'',body:'',attachments:[],...draft};
 if(!Array.isArray(data.attachments))data.attachments=[];
 if(to)data.to=to.split(',').map(x=>lookup(contacts,x.trim()).id);
 const names=()=>data.to.map(id=>contacts.find(p=>p.id===id)?.name||'Contato indisponível').join(', ');
 if(v.pref.mode==='cli'){
  const confirm=()=>v.ask(`De ${senders.find(c=>c.id===data.senderId)?.name||store.user.name} · Para ${names()} · ${data.subject}\n${data.attachments.map(a=>(docs.find(d=>d.id===a.id)?.title||"Anexo")+(a.grant?" [liberar acesso]":" [referência]")).join(", ")}\n${data.body}\n\nsend · draft · append · attach arquivo.txt${store.user.isGM?' · from contato · grant':''} · remove`,async answer=>{
   const [cmd,...rest]=answer.trim().split(/\s+/),arg=rest.join(' ');
   if(['send','enviar'].includes(cmd))return send(v,data);
   if(cmd==='draft'){await save(v,data);v.message('Rascunho salvo. Use mail draft para continuar.');return;}
   if(cmd==='append')return line();
   if(cmd==='from'&&store.user.isGM)data.senderId=lookup(senders,arg).id;
   else if(cmd==='grant'&&store.user.isGM&&data.attachments.length)data.attachments[0].grant=!data.attachments[0].grant;
   else if(cmd==='remove')data.attachments=[];
   else if(cmd==='attach'){
    const doc=docs.find(d=>filename(d)===arg.replace(/^\//,''));
    if(!doc)throw new Error('Informe o caminho completo do arquivo. O rascunho foi preservado.');
    data.attachments=[{id:doc.id,grant:false}];
   }
   await save(v,data);confirm();
  });
  const line=()=>v.ask(`${names()} / ${data.subject}\n${data.body?data.body+'\n':''}Digite uma linha ou . para revisar. Esc salva e sai.`,async text=>{
   if(text==='.')return confirm();
   if(data.body.length+text.length+1>30000)throw new Error('Limite de 30 mil caracteres. Use mail draft para retomar.');
   data.body+=(data.body?'\n':'')+text;await save(v,data);line();
  });
  const subject=()=>v.ask(`Para ${names()}\nAssunto${data.subject?' [Enter mantém '+data.subject+']':''}`,async text=>{
   data.subject=text.trim()||data.subject;await save(v,data);line();
  });
  if(data.to.length)return data.subject?line():subject();
  v.ask(`${contacts.map((p,i)=>(i+1)+'  '+p.name).join('\n')}\nDestinatário por nome ou número. Separe vários com vírgulas.`,async answer=>{
   data.to=answer.split(',').map(x=>lookup(contacts,x.trim()).id);await save(v,data);subject();
  });
  return;
 }
 const attachment=data.attachments[0],missing=attachment&&!docs.some(d=>d.id===attachment.id);
 v.draw(`<div class="bt-label">CORREIO / REDAÇÃO</div><h2>Nova correspondência</h2>
 <form class="bt-form bt-compose">
 <div class="bt-editor-grid"><label>Destinatário<select name="to" required><option value="">Selecione um contato</option>${options(contacts,data.to[0])}</select></label>
 ${store.user.isGM?`<label>Remetente<select name="senderId"><option value="">${h(store.user.name)}</option>${options(senders,data.senderId)}</select></label>`:''}</div>
 <label>Assunto<input name="subject" value="${h(data.subject)}" maxlength="160" required></label>
 <label>Mensagem<textarea name="body" maxlength="30000" required>${h(data.body)}</textarea></label>
 <label>Anexo<select name="attachment"><option value="">Sem anexo</option>${options(docs.map(d=>({id:d.id,name:d.title+' / '+(d.folder||'/')})),attachment?.id)}</select></label>
 ${missing?'<small>Anexo indisponível. Escolha outro se necessário.</small>':''}
 ${store.user.isGM?`<label class="bt-row"><input name="grant" type="checkbox" ${!missing&&attachment?.grant?'checked':''}>Liberar acesso ao documento para o destinatário</label>`:''}
 <div class="bt-row"><button type="submit">Enviar</button><button type="button" id="bt-save-draft">Salvar rascunho</button><button type="button" data-cmd="mail">Voltar</button></div>
 <p class="bt-feedback" role="status"></p></form>`);
 const form=v.output.querySelector('form'),feedback=form.querySelector('.bt-feedback');
 const collect=()=>{
  const f=new FormData(form);
  return {...data,to:[f.get('to')],senderId:f.get('senderId')||undefined,sender:undefined,
   subject:f.get('subject'),body:f.get('body'),attachments:f.get('attachment')?[{id:f.get('attachment'),grant:f.has('grant')}]:[]};
 };
 form.oninput=e=>{
  if(['to','attachment'].includes(e.target.name)&&form.elements.grant)form.elements.grant.checked=false;
  save(v,collect()).catch(()=>feedback.textContent='Falha ao salvar o rascunho.');
 };
 form.onsubmit=async e=>{
  e.preventDefault();if(v.sending)return;
  const payload=collect();
  const controls=[...form.elements];controls.forEach(el=>el.disabled=true);
  try{await send(v,payload);}catch(error){feedback.textContent=error.message;controls.forEach(el=>el.disabled=false);}
 };
 form.querySelector('#bt-save-draft').onclick=async()=>{
  try{await save(v,collect());feedback.textContent='Rascunho salvo.';}catch{feedback.textContent='Não foi possível salvar. Mantenha a janela aberta.';}
 };
}
