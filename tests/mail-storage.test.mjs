import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {FoundryStore} from '../scripts/foundry-store.js';
import {ID,escapeHTML} from '../scripts/core.js';
import {registerMailHooks,encodePacket,decodePacket} from '../scripts/mail-storage.js';

function setup(){
 globalThis.document=new JSDOM('<li class="message" data-message-id="old">legacy</li>').window.document;
 const hooks={};
 globalThis.Hooks={on:(name,fn)=>hooks[name]=fn,once:(name,fn)=>hooks[name]=fn};
 globalThis.ui={notifications:{warn(){}}};
 registerMailHooks();
 const collection=(...items)=>{items.get=id=>items.find(i=>i.id===id);items.contents=items;return items;};
 const users=collection({id:'gm',name:'GM',isGM:true,active:true},{id:'a',name:'A'},{id:'b',name:'B'},{id:'c',name:'C'});
 const messages=collection(),journal=collection();
 globalThis.game={user:users[0],users,journal,messages,world:{id:'test'},folders:collection()};
 const store=new FoundryStore();
 store.nativeFolder=async()=>null;
 const as=id=>{game.user=users.get(id);store.user=game.user;return store;};
 globalThis.JournalEntry={create:async data=>{
  const j={id:'J'+journal.length,ownership:data.ownership,getFlag:(_,k)=>data.flags[ID][k],toObject:()=>data,
   testUserPermission:u=>u.isGM||data.ownership[u.id]===2,delete:async()=>journal.splice(journal.indexOf(j),1)};
  journal.push(j);return j;
 },deleteDocuments:async ids=>{for(const id of ids)await journal.get(id).delete();}};
 let n=0;
 globalThis.ChatMessage={create:async(data,options)=>{
  const m={id:'msg'+(++n),...data,options,getFlag:(_,k)=>data.flags[ID][k],author:game.user,timestamp:1234,isContentVisible:true,
   delete:async()=>{if(hooks.preDeleteChatMessage(m)!==false)messages.splice(messages.indexOf(m),1);}};
  messages.push(m);return m;
 }};
 const legacy=async()=>{const m=await ChatMessage.create({content:escapeHTML(JSON.stringify({subject:'Correio',body:'Olá <&> Árvore',to:['a'],attachments:[],sender:'NPC'})),whisper:['a','gm'],flags:{[ID]:{kind:'mail'}}});m.id='old';return m;};
 return {store,as,users,journal,messages,hooks,legacy};
}
test('chat hooks registered before ready erase only Babel rows, including already-rendered copies',async()=>{
 const {hooks,legacy}=setup(),m=await legacy(),row=document.querySelector('li');
 hooks.ready();assert.equal(row.textContent,'');assert.equal(row.hidden,true);
 for(const kind of ['mail','hack-result','cipher-request','access-result','dice',undefined]){
  const el=document.createElement('li');el.textContent='content';
  hooks.renderChatMessageHTML({getFlag:()=>kind},el);
  assert.equal(el.hidden,!['dice',undefined].includes(kind));
 }
 assert.equal(hooks.preDeleteChatMessage({getFlag:()=>undefined}),undefined);
 assert.match(m.content,/rvore/);
});
test('migration retains legacy IDs, participants, author, archive state and text across journal maintenance',async()=>{
 const {store,as,journal,messages,legacy}=setup();
 await legacy();assert.deepEqual(await store.syncMail(),{saved:1,failed:0});
 assert.equal(messages.length,0);assert.equal(journal.length,1);
 assert.equal((await store.sourceJournals()).length,0);
 assert.deepEqual(journal[0].ownership,{default:0,a:2});
 const backup=await store.journalBackup();assert.equal(backup.journals.length,0);
 await store.resetJournals(backup,'LIMPAR test');assert.equal(journal.length,1);
 assert.equal((await as('c').mails()).length,0);
 const [mail]=await as('a').mails();assert.equal(mail.id,'old');assert.equal(mail.sender,'NPC');assert.equal(mail.body,'Olá <&> Árvore');
 assert.throws(()=>as('a').purgeMail('old'),/mestre/);
 await as('gm').purgeMail('old');assert.equal(journal.length,0);
});
test('failed write or deletion keeps source; retry handles duplicates, invalid rows and unrelated messages',async()=>{
 const {store,messages,journal,legacy}=setup(),m=await legacy(),create=JournalEntry.create;
 const bad=await legacy();bad.id='bad';bad.content='?';
 messages.push({id:'normal',getFlag:()=>undefined});
 JournalEntry.create=async()=>{throw Error('offline');};
 assert.equal((await store.syncMail()).failed,2);assert.equal(messages.length,3);
 JournalEntry.create=create;const remove=m.delete;m.delete=async()=>{};
 assert.equal((await store.syncMail()).failed,2);assert.equal(journal.length,1);assert.equal((await store.mails()).length,1);
 m.delete=remove;assert.deepEqual(await store.syncMail(),{saved:1,failed:1});
 assert.equal(journal.length,1);assert.deepEqual(messages.map(m=>m.id),['bad','normal']);
});
test('GM posts directly to mailbox, offline player uses silent transport without chat markup or impersonation',async()=>{
 const {store,as,users,messages}=setup();
 const body='ação 😄 [[1d20]] <b> teste\n'.repeat(700);
 assert.equal(decodePacket({content:encodePacket({body})}).body,body);
 await store.send({subject:'GM',body,to:['a']});assert.equal(messages.length,0);
 users[0].active=false;const m=await as('b').send({to:['a'],subject:'Teste',body,sender:'Fake'});
 assert.equal(m.options.notify,false);assert.equal(m.options.scroll,false);assert.equal(m.options.chatBubble,false);assert.ok(!m.content.includes('[[1d20]]'));
 assert.equal((await as('c').mails()).length,0);assert.equal((await as('a').mails()).length,2);
 users[0].active=true;await as('gm').syncMail();assert.equal(messages.length,0);
 const [letter]=await as('b').mails();assert.equal(letter.sender,'B');assert.equal(letter.body,body);
 assert.equal((await as('c').mails()).length,0);
});
test('a fabricated logical recipient never broadens a native whisper',async()=>{
 const {store,legacy,journal,messages}=setup();const m=await legacy();m.whisper=['gm'];
 assert.equal((await store.syncMail()).failed,1);assert.equal(journal.length,0);assert.equal(messages.length,1);
});

test('moving a credential through native recursive flag updates retires the original path',async()=>{
 const {store}=setup(),before={'folder:old':{fingerprint:'demo'}},data={credentials:before,credentialSecrets:{'folder:old':'local'}};
 store.privateConfig=async()=>({getFlag:(_,key)=>data[key],setFlag:async(_,key,v)=>Object.assign(data[key],v)});
 await store.applyCredentialMove(await store.planCredentialMove('old','new'));
 assert.equal(data.credentials['folder:old'],null);assert.equal(data.credentialSecrets['folder:old'],null);
 assert.equal(data.credentialSecrets['folder:new'],'local');
 await store.applyCredentialMove(await store.planCredentialMove('new','old'));
 assert.equal(data.credentials['folder:old'].fingerprint,'demo');assert.equal(data.credentialSecrets['folder:new'],null);
});
