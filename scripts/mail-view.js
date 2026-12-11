import {escapeHTML as h,fold,parse} from './core.js';
import {filename,resolveFile,englishMail} from './terminal-files.js';
import {confirmOperation} from './lifecycle-view.js';
import {compose} from './mail-compose.js';

const labels={entrada:'Entrada',enviados:'Enviados',arquivados:'Arquivados',lixeira:'Lixeira'};
const file=m=>filename(m,'eml');
const button=(cmd,label,cls='')=>`<button type="button" class="${cls}" data-cmd="mail ${h(cmd)}">${label}</button>`;
const date=m=>new Date(m.time).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
async function state(store){
 const [all,read,archive,trash]=await Promise.all([store.mails(),...['read','archived','mailTrash'].map(k=>store.personal(k))]);
 const self=store.user.id,archived=new Set(archive),deleted=new Set(trash),seen=new Set(read);
 const incoming=m=>m.to.includes(self)||(store.user.isGM&&m.author!==self);
 const unread=m=>m.author!==self&&incoming(m)&&!seen.has(m.id)&&!archived.has(m.id)&&!deleted.has(m.id);
 return {all,archived,deleted,seen,unread,incoming,self};
}

function updateBadge(view,s){
 const n=s.all.filter(s.unread).length;
 const btn=view.root.querySelector('.bt-sidebar [data-cmd="mail"]');
 if(btn){btn.querySelector(".bt-unread-badge")?.remove();btn.insertAdjacentHTML("beforeend",`${n?`<span class="bt-unread-badge" aria-label="${n} novas">${n}<span class="bt-sr-only"> nova${n>1?'s':''}</span></span>`:''}`);}
 const counter=view.root.querySelector('[data-unread]');
 if(counter){counter.hidden=!n;counter.textContent=`${n} nova${n===1?'':'s'}`;}
}
async function list(view,folder,s,filter=''){
 const cli=view.pref.mode==='cli';
 const rows=s.all.filter(m=>{
  if(folder==='lixeira')return s.deleted.has(m.id);
  if(s.deleted.has(m.id))return false;
  if(folder==='arquivados')return s.archived.has(m.id);
  if(folder==='enviados')return m.author===s.self;
  return s.incoming(m)&&!s.archived.has(m.id);
 }).sort((a,b)=>b.time-a.time);
 const people=[view.store.user,...await view.store.contacts()];
 const recipients=m=>m.to.map(id=>people.find(c=>c.id===id)?.name||'Contato').join(', ');
 const matches=(m,q)=>fold([m.subject,m.sender,recipients(m),m.body].join(' ')).includes(fold(q));
 const selected=cli?rows.filter(m=>matches(m,filter)):rows;
 view.mailFolder=folder;view.mailQuery=filter;view.mailRefs=selected.map(m=>m.id);
 const nav=Object.entries(labels).map(([id,name])=>button(englishMail[id],name)).join('');
 const counts=new Map();
 for(const m of s.all)counts.set(file(m),(counts.get(file(m))||0)+1);
 const items=selected.map((m,i)=>{
  const who=folder==='enviados'?'Para '+recipients(m):m.sender;
  const fresh=s.unread(m);
  const info=`${h(who)} · ${h(date(m))}${m.attachments?.length?' · + anexo':''}`;
  return `<div class="bt-file bt-mail-item ${fresh?'bt-unread':''}"><span>${cli?String(i+1).padStart(2,'0')+' ':''}${fresh?'NOVO':m.author===s.self?'ENV.':'LIDO'}</span>${cli?`<pre>${h(m.subject)}\n${info}</pre>`:button('read '+(counts.get(file(m))>1?String(i+1):file(m)),`<b>${h(m.subject)}</b><small>${info}</small>`)}</div>`;
 }).join('');
 view.draw(`<div class="bt-label" data-mail-list>REDE BABEL / ${labels[folder].toUpperCase()} / ${selected.length}</div>
 <h2>Correspondência</h2>
 <div class="bt-toolbar bt-mail-folders" aria-label="Caixas de correspondência">${button('compose','+ Escrever','bt-primary')}${nav}${button('draft','Rascunho')}</div>
 ${cli?'<p class="bt-muted">mail read 1 · mail compose · mail sent · mail archived · mail trash · mail search termo</p>':'<form class="bt-mail-search"><label>Pesquisar nesta caixa<input type="search" placeholder="Assunto, contato ou mensagem"></label><button>Pesquisar</button></form><p class="bt-search-status bt-muted" role="status" hidden></p>'}
 ${items||'<p class="bt-empty">Nenhuma mensagem nesta caixa.</p>'}
 <div class="bt-mail-foot"><small>O mestre tem acesso administrativo à correspondência da mesa.</small>${view.store.user.isGM&&!view.store.demo?(cli?'<small>mail sync</small>':button('sync','Sincronizar correio')):''}</div>`);
 view.output.querySelector(`[data-cmd="mail ${englishMail[folder]}"]`)?.setAttribute('aria-current','page');
 if(cli)return;
 const form=view.output.querySelector('.bt-mail-search'),input=form.querySelector('input'),result=view.output.querySelector('.bt-search-status');
 const links=[...view.output.querySelectorAll('.bt-mail-item')];
 const apply=()=>{
  view.mailQuery=input.value;
  let count=0;
  links.forEach((row,i)=>{row.hidden=!matches(rows[i],input.value);if(!row.hidden)count++;});
  result.hidden=!input.value;
  result.textContent=count?`${count} resultado${count===1?'':'s'}`:'Nenhuma mensagem corresponde à pesquisa.';
 };
 input.value=filter;input.oninput=apply;form.onsubmit=e=>{e.preventDefault();apply();};apply();
}

async function read(view,m,s){
 const store=view.store,cli=view.pref.mode==='cli',id=m.id;
 if(!s.seen.has(id)){s.seen.add(id);await store.personal('read',[...s.seen]);}
 const deleted=s.deleted.has(id),archived=s.archived.has(id);
 const folder=deleted?'lixeira':archived?'arquivados':m.author===s.self?'enviados':'entrada';
 const people=[store.user,...await store.contacts()];
 const to=m.to.map(id=>people.find(c=>c.id===id)?.name||'Contato').join(', ');
 const suffix=s.all.some(x=>x.id!==id&&file(x)===file(m))?'':' '+file(m);
 const actions=deleted?[['restore','Restaurar'],...(store.user.isGM?[['purge','Excluir para todos']]:[])]:
 [['reply','Responder'],['forward','Encaminhar'],archived?['restore','Restaurar']:['archive','Arquivar'],['delete','Mover para lixeira']];
 const attachments=await Promise.all((m.attachments||[]).map(async a=>{
  const d=await store.get(a.id);
  if(!d)return '<p class="bt-muted">Anexo indisponível para sua credencial.</p>';
  return cli?`<p>Anexo · cat /${h(filename(d))}</p>`:`<button data-cmd="cat /${h(filename(d))}">↗ ${h(d.title)}</button>`;
 }));
 view.draw(`<div data-letter="${h(id)}" class="bt-label">CORREIO / ${labels[folder].toUpperCase()}</div>
 <h2>${h(m.subject)}</h2><div class="bt-envelope"><span>De <b>${h(m.sender)}</b></span><span>Para <b>${h(to)}</b></span><time>${h(date(m))}</time></div>
 <pre class="bt-letter-body">${h(m.body)}</pre>${attachments.join('')}
 ${cli?`<p class="bt-muted">${h(file(m))}<br>${actions.map(([a])=>'mail '+a).join(' · ')} · mail ${englishMail[folder]}</p>`:
 `<div class="bt-toolbar">${button(englishMail[folder],'← '+labels[folder])}${actions.map(([a,t])=>button(a+suffix,t,a==='purge'?'bt-danger':'')).join('')}</div>`}`);
}
export const mailView={
 compose,
 async refreshUnread(){const s=await state(this.store);if(this.active)updateBadge(this,s);},
 async refreshMailbox(){
  clearTimeout(this.mailRefresh);
  this.mailRefresh=setTimeout(async()=>{
   if(!this.active)return;
   try{
    const old=this.output.querySelector('[data-mail-list],[data-letter]'),s=await state(this.store);
    if(!this.active)return;
    updateBadge(this,s);
    if(!old||!this.output.contains(old)||this.pending)return;
    if(old.hasAttribute('data-letter')){
     if(!s.all.some(m=>m.id===old.dataset.letter))this.message('Mensagem excluída pelo mestre.');
     return;
    }
    if(this.pref.mode==='cli')return; // Numbered references stay paired with the displayed list.
    const focused=document.activeElement===this.output.querySelector('input'),pos=document.activeElement?.selectionStart;
    const area=this.root.querySelector('.bt-content'),scroll=area.scrollTop;
    await list(this,this.mailFolder,s,this.mailQuery);
    area.scrollTop=scroll;
    if(focused){const input=this.output.querySelector('input');input?.focus();input?.setSelectionRange(pos,pos);}
   }catch{console.warn('Babel: não foi possível atualizar o correio.');}
  },100);
 },
 async mailCommand(args){
  this.current=null;this.brand();
  const [action='entrada',...rest]=parse('mail '+args.join(' ')).args;
  const ref=rest.join(' '),store=this.store;
  if(action==='escrever')return this.compose(null,ref);
  if(action==='rascunho'){await this.draftWrite;return this.compose(await store.personal('draft'));}
  if(action==='sync'){
   store.assertGM();if(!store.syncMail)return this.message('Sincronização disponível no Foundry.');
   const {saved,failed}=await store.syncMail();
   this.message(failed?`${failed} pendente(s). Os originais foram mantidos. Não limpe o chat.`:`Correio em dia. ${saved} mensagem(ns) transferida(s).`,!!failed);return;
  }
  const s=await state(store);
  if(Object.hasOwn(labels,action)||action==='search'){
   await list(this,action==='search'?this.mailFolder||'entrada':action,s,action==='search'?ref:'');
  }else{
   const target=ref?(/^\d+$/.test(ref)?this.mailRefs?.[Number(ref)-1]:ref):this.output.querySelector('[data-letter]')?.dataset.letter;
   const m=target&&(s.all.find(x=>x.id===target)??resolveFile(s.all,target,'eml'));
   if(!m)throw new Error('Mensagem indisponível. Use mail e depois mail read 1 ou o nome .eml.');
   const id=m.id;
   if(action==='ler')await read(this,m,s);
   else if(action==='responder'){
    const to=m.author===s.self?m.to:[(await store.contacts()).some(c=>c.id===m.senderId)?m.senderId:m.author];
    return this.compose({to,subject:('Re: '+m.subject).slice(0,160),body:'',replyTo:id});
   }else if(action==='encaminhar'){
    return this.compose({to:[],subject:('Enc: '+m.subject).slice(0,160),body:'\n\n--- Mensagem encaminhada ---\n'+m.sender+'\n'+m.body,attachments:(m.attachments||[]).map(a=>({...a,grant:false}))});
   }else if(action==='purge'){
    store.assertGM();
    if(!s.deleted.has(id))throw new Error('Mova a mensagem para sua lixeira primeiro.');
    return confirmOperation(this,'Excluir definitivamente para todos?',m.subject+'\nA mensagem desaparecerá de todas as caixas. Os documentos anexos serão preservados.',()=>store.purgeMail(id),()=>this.mailCommand(['trash']),'mail trash');
   }else{
    const trash=action==='excluir'||s.deleted.has(id);
    const ids=trash?s.deleted:s.archived;
    if(action==='excluir'||action==='arquivar'&&!trash)ids.add(id);
    else if(['restaurar','desarquivar'].includes(action))ids.delete(id);
    else throw new Error('Use mail read, archive, restore, delete ou trash.');
    await store.personal(trash?'mailTrash':'archived',[...ids]);
    return this.mailCommand([action==='excluir'?'trash':action==='arquivar'||s.archived.has(id)?'archived':m.author===s.self?'sent':'inbox']);
   }
  }
  updateBadge(this,s);
 }
};
