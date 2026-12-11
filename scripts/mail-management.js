import {mailbox,encodePacket,silent} from './mail-storage.js';
import {randomUUID} from './crypto-runtime.js';
import {ID} from './core.js';

async function prepare(store,data){
 const contacts=await store.contacts(),valid=[...contacts,store.user];
 if(!Array.isArray(data.to)||!data.to.length||data.to.some(id=>!valid.some(c=>c.id===id))||!data.subject?.trim()||!data.body?.trim())throw new Error('Informe destinatário disponível, assunto e mensagem.');
 if(data.body.length>30000||data.subject.length>160)throw new Error('Mensagem muito longa.');
 const sender=store.user.isGM&&data.senderId?(await store.contactCatalog()).find(c=>c.id===data.senderId):null;
 if(store.user.isGM&&data.senderId&&!sender)throw new Error('Remetente não cadastrado.');
 const attachments=[];
 for(const a of data.attachments||[]){const doc=await store.get(a.id);if(!doc)throw new Error('Anexo indisponível.');if(a.grant&&store.user.isGM&&!doc.approved)throw new Error('Aprove o documento antes de conceder acesso.');attachments.push({id:a.id,grant:!!a.grant&&store.user.isGM});}
 return {to:[...new Set(data.to)],subject:data.subject,body:data.body,sender:sender?.name||(store.user.isGM?data.sender:undefined)||store.user.name,senderId:sender?.id||store.user.id,attachments,replyTo:data.replyTo};
}
export const demoMail={async purgeMail(id){this.assertGM();this.state.mail=this.state.mail.filter(m=>m.id!==id);this.save();},async send(data){
 const body=await prepare(this,data),mail={...body,id:randomUUID(),author:this.user.id,time:Date.now()};
 this.state.mail.push(mail);this.save();
 for(const a of body.attachments)if(a.grant)for(const id of body.to)if(this.users.some(u=>u.id===id))await this.access(a.id,id,true);
 return mail;
}};
export const foundryMail={
 ...mailbox,
 async send(data){
  const body=await prepare(this,data),recipients=body.to.filter(id=>game.users.get(id));
  const whisper=[...new Set([...recipients,...game.users.filter(u=>u.isGM).map(u=>u.id)])];
  if(!whisper.length)throw new Error('Não há destinatário disponível.');
  const message=this.user.isGM?await this.deliver(body):await ChatMessage.create({
   content:encodePacket(body),whisper,flags:{[ID]:{kind:'mail'}}
  },{...silent});
  if(!message)throw new Error('O Foundry não confirmou o envio. Seu rascunho foi mantido.');
  try{for(const a of body.attachments)if(a.grant)for(const id of recipients)await this.access(a.id,id,true);}catch{return {attachmentWarning:'Mensagem enviada. Confira as permissões do anexo antes de liberar o acesso.'};}
  return message;
 }
};
