import {ID,canReadMail} from './core.js';
import {randomUUID} from './crypto-runtime.js';

// Player accounts cannot create private Journals. A native whisper is a durable
// outbox until the elected GM can commit it, including after an offline send.
export const silent={notify:false,scroll:false,chatBubble:false};
const kinds=new Set(['mail','access-request','access-result','cipher-request','cipher-result','hack-request','hack-result']);
const kindOf=m=>m?.flags?.[ID]?.kind??m?.getFlag?.(ID,'kind');
const packet='BBL1.';
export function encodePacket(data){
 const bytes=new TextEncoder().encode(JSON.stringify(data));
 let binary='';
 for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return packet+btoa(binary);
}
export function decodePacket(message){
 const source=String(message._source?.content??message.content??'');
 if(source.startsWith(packet))return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(source.slice(packet.length)),c=>c.charCodeAt(0))));
 // Legacy whispers were escaped JSON. Never mount their markup in the page.
 const template=document.createElement('template');template.innerHTML=source;
 const text=template.content.textContent.trim();
 if(text.startsWith(packet))return decodePacket({content:text});
 return JSON.parse(text);
}

export function hidePacket(message,html){
 if(!kinds.has(kindOf(message)))return;
 const row=html?.nodeType?html:html?.[0];
 if(!row?.style)return;
 row.hidden=true;
 row.setAttribute('aria-hidden','true');
 row.style.setProperty('display','none','important');
 // Keep the list item for Foundry's pagination. Remove content from all copies,
 // including chat notifications, without modifying the underlying Document.
 // Other systems may still decorate the header after this hook.
 const body=row.querySelector('.message-content');
 if(body)body.replaceChildren();
 else if(!row.querySelector('.message-header'))row.replaceChildren();
}
export function registerMailHooks(){
 // The initial chat log is rendered BEFORE ready.
 Hooks.on('renderChatMessageHTML',hidePacket);
 const sweep=()=>{
  for(const row of document.querySelectorAll('.message[data-message-id]'))hidePacket(game.messages?.get(row.dataset.messageId),row);
 };
 Hooks.on('renderChatLog',sweep);
 Hooks.once('ready',sweep);
 Hooks.on('preDeleteChatMessage',m=>{
  if(kindOf(m)!=='mail'||!m.isContentVisible||verifiedCopies.has(m.id))return;
  // This is only a guard for a pending transfer, never for a stored letter.
  if(!warned){warned=true;ui.notifications.warn('Babel está aguardando a cópia do correio. Entre como mestre e use mail sync antes de limpar o chat.');setTimeout(()=>warned=false,5000);}
  return false;
 });
}
let warned=false;
const verifiedCopies=new Set();
const record=j=>j.getFlag(ID,'mailRecord');
const valid=m=>m&&typeof m.id==='string'&&typeof m.author==='string'&&Number.isFinite(m.time)&&
 typeof m.subject==='string'&&typeof m.body==='string'&&Array.isArray(m.to)&&m.to.every(x=>typeof x==='string')&&
 Array.isArray(m.attachments)&&m.attachments.every(a=>typeof a?.id==='string');
function readWhisper(m,user){
 if(kindOf(m)!=='mail'||!m.isContentVisible||!m.whisper?.length||!m.id)return;
 const author=m.author?.id||m._source?.author;
 if(!author||(!user.isGM&&author!==user.id&&!m.whisper.includes(user.id)))return;
 const d=decodePacket(m);
 if(!Array.isArray(d?.to)||!d.to.every(id=>typeof id==='string'))return;
 // Never broaden the actual recipient list based on player-supplied fields.
 if(d.to.some(id=>!m.whisper.includes(id)&&!id.startsWith('npc-')))return;
 const gm=m.author?.isGM;
 const mail={id:m.id,author,time:m.timestamp,to:d.to,subject:d.subject,body:d.body,
  sender:String(gm&&d.sender||m.author?.name||'Conta removida'),senderId:String(gm&&d.senderId||author),
  attachments:d.attachments??[],...(typeof d.replyTo==='string'?{replyTo:d.replyTo}:{})};
 if(valid(mail)&&canReadMail(mail,user))return mail;
}
function authorized(j,user){
 const m=record(j);
 return valid(m)&&canReadMail(m,user)&&(user.isGM||j.testUserPermission(user,'OBSERVER'));
}

const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
 ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
function verify(j,mail){
 const copy=record(j);
 if(!valid(copy)||canonical(copy)!==canonical(mail)||j.ownership.default!==0)throw new Error('Não foi possível conferir a cópia do correio.');
 for(const user of game.users){
  if(!user.isGM&&j.testUserPermission(user,'OBSERVER')!==canReadMail(mail,user))throw new Error('Confira as permissões do correio.');
 }
}
async function storeLetter(store,mail){
 store.assertGM();
 const existing=game.journal.find(j=>record(j)?.id===mail.id);
 if(existing){verify(existing,mail);return existing;}
 const ownership={default:0};
 for(const u of game.users)if(!u.isGM&&canReadMail(mail,u))ownership[u.id]=2;
 const j=await JournalEntry.create({name:'Babel — Correio',folder:await store.nativeFolder('Correio',{system:true}),
  ownership,flags:{[ID]:{mailRecord:mail}}},{renderSheet:false});
 if(!j||!game.journal.get(j.id))throw new Error('O Foundry não confirmou a entrega.');
 verify(game.journal.get(j.id),mail);
 return j;
}

let queue=Promise.resolve();
function serialized(work){
 const task=queue.catch(()=>{}).then(work);queue=task;return task;
}
export const mailbox={
 async mails(){
  const rows=new Map();
  for(const j of game.journal)if(authorized(j,this.user))rows.set(record(j).id,record(j));
  for(const m of game.messages){
   if(kindOf(m)!=='mail'||rows.has(m.id))continue;
   try{const mail=readWhisper(m,this.user);if(mail)rows.set(mail.id,mail);}catch{/* A damaged legacy row must not break the mailbox. */}
  }
  return [...rows.values()];
 },
 async deliver(body){
  this.assertGM();
  const mail={...body,id:randomUUID(),time:Date.now(),author:this.user.id};
  if(mail.replyTo===undefined)delete mail.replyTo;
  await storeLetter(this,mail);return mail;
 },
 syncMail(onlyId=null){
  this.assertGM();
  return serialized(async()=>{
   let saved=0,failed=0;
   const pending=game.messages.filter(m=>kindOf(m)==='mail'&&(!onlyId||m.id===onlyId)&&m.isContentVisible);
   for(const m of pending){
    if(this.electedGM?.id!==this.user.id)throw new Error('A sincronização depende do mestre ativo responsável.');
    if(!game.messages.get(m.id))continue;
    try{
     const mail=readWhisper(m,this.user);
     if(!mail)throw new Error();
     await storeLetter(this,mail);
     const live=game.messages.get(m.id);
     if(live&&JSON.stringify(readWhisper(live,this.user))!==JSON.stringify(mail))throw new Error();
     verifiedCopies.add(m.id);
     try{if(live)await live.delete();}finally{verifiedCopies.delete(m.id);}
     if(game.messages.get(m.id))throw new Error();
     saved++;
    }catch{failed++;}
   }
   return {saved,failed};
  });
 },
 purgeMail(id){
  this.assertGM();
  return serialized(async()=>{
   const letters=game.journal.filter(j=>record(j)?.id===id&&authorized(j,this.user));
   if(letters.length!==1||kindOf(game.messages.get(id))==='mail')throw new Error('Correspondência pendente ou indisponível. Use mail sync antes de excluir.');
   await letters[0].delete();
   if(game.journal.get(letters[0].id))throw new Error('O Foundry não confirmou a exclusão.');
  });
 }
};
