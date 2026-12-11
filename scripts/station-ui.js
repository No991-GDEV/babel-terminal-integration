import {escapeHTML as h,fold} from './core.js';

const glyphs={
 tower:'M2 21h20M4 18h16M6 18V9h3V5h3V2h3v6h3v10M9 9v6m3-10v10m3-7v7',
 ls:'M2 6h8l2 3h10v11H2z M2 9h10',
 mail:'M2 5h20v14H2z M2 6l10 8L22 6',
 ciphers:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
 help:'M3 4h6l3 2 3-2h6v15h-6l-3 2-3-2H3z M12 6v15',
 admin:'M12 2l9 4v5q0 7-9 11-9-4-9-11V6z M8 11l3 3 5-5',
 settings:'M3 5h18M3 12h18M3 19h18 M8 3v4m8 3v4m-8 3v4',
 console:'M4 6l6 6-6 6 M12 18h8',
 panel:'M3 4h18v16H3z M10 4v16 M10 11h11'
};
const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round"><path d="${glyphs[k]}"/></svg>`;
const nav=(cmd,label)=>`<button type="button" data-cmd="${cmd}">${icon(cmd)}<span>${label}</span></button>`;
export function stationLayout(user){
 return `<section class="babel-terminal" aria-label="Terminal Babel">
 <header class="bt-top"><b>${icon('tower')} BABEL <span>/</span> <em>TERMINAL</em></b>
 <div class="bt-switch"><span data-unread role="status" hidden></span><button type="button" data-cmd="mode cli">${icon('console')} Console</button><button type="button" data-cmd="mode panel">${icon('panel')} Painel</button></div></header>
 <div class="bt-body"><nav class="bt-sidebar" aria-label="Navegação">
 <p>ESTAÇÃO PESSOAL</p>${nav('ls','Arquivos')}${nav('mail','Correio')}${nav('ciphers','Cifras')}${nav('help','Manual')}
 <div class="bt-spacer"></div>${user.isGM?nav('admin','Mestre'):''}${nav('settings','Preferências')}
 </nav><div class="bt-content"><div class="bt-screen"><div class="bt-brand"></div><details class="bt-session-log" hidden><summary>Últimos comandos</summary><div class="bt-history" hidden></div></details><article class="bt-output"></article></div></div></div>
 <form class="bt-command" autocomplete="off"><label for="bt-input-${h(user.id)}">babel:~ $</label><input id="bt-input-${h(user.id)}" aria-label="Comando" spellcheck="false" autocapitalize="off" autocorrect="off"><span class="bt-cursor" aria-hidden="true">▌</span></form>
 <footer class="bt-bottom"><span class="bt-status"></span><span class="bt-version">AFTER ASHES · 0.8.0</span><span></span></footer></section>`;
}
export function stationStatus(v){
 const online=v.store.demo?v.store.state.gmOnline:v.store.gmOnline;
 const status=v.root.querySelector('.bt-status');
 status.dataset.online=String(!!online);
 status.textContent=`${v.store.user.name}  /  ${online?'Mestre conectado':'Mestre ausente'}`;
 for(const btn of v.root.querySelectorAll('.bt-switch button')){
  const on=btn.dataset.cmd==='mode '+v.pref.mode;
  btn.setAttribute('aria-pressed',String(on));btn.disabled=on;
 }
}
export function directoryHeader(view,folder,filter,count){
 if(view.pref.mode==='cli')return;
 const root=view.output;
 const trail=folder.split('/').filter(Boolean);
 const bar=document.createElement('div');bar.className='bt-library-bar';
 bar.innerHTML=`<nav aria-label="Caminho"><button data-cmd="cd /">Raiz</button>${trail.map((part,i)=>`<span>/</span><button data-cmd="cd /${h(trail.slice(0,i+1).join('/'))}">${h(part)}</button>`).join('')}<small>${count} ${count===1?'item':'itens'}</small></nav>
 <form role="search"><input type="search" aria-label="Pesquisar em todo o acervo" placeholder="Buscar no acervo" value="${h(filter)}"><button>Buscar</button></form>`;
 const form=bar.querySelector('form');
 form.onsubmit=e=>{e.preventDefault();const term=form.querySelector('input').value.trim();view.navigate(term?'search '+term:'ls');};
 const title=root.querySelector('h2');
 title.after(bar);
 const actions=root.querySelector('.bt-library-actions');
 if(actions)bar.after(actions);
}
const groups=[
 ['Arquivos','ls cd pwd search cat page image unlock back'],
 ['Correio','mail'],
 ['Decifração','ciphers analyze john encrypt begin start guess status assist session aid pause resume time'],
 ['Estação','mode whoami settings history clear cancel help'],
 ['Mestre','journal mkdir folders access approve grant revoke passwd group edit trash restore folder import admin maintenance']
];
export function organizeHelp(view,term=''){
 const output=view.output;
 const rows=[...output.querySelectorAll('.bt-help > div')];
 if(!rows.length)return;
 const heading=output.querySelector('h2');
 const filter=document.createElement('form');filter.className='bt-help-search';filter.setAttribute('role','search');
 filter.innerHTML='<input type="search" aria-label="Filtrar comandos" placeholder="Filtrar por comando ou descrição"><span role="status"></span>';
 const list=document.createElement('section');list.className='bt-reference';
 for(const [title,commands] of groups){
  const matched=rows.filter(row=>commands.split(' ').includes(row.querySelector('dt').textContent.split(' ')[0]));
  if(!matched.length)continue;
  const section=document.createElement('section');
  section.innerHTML=`<h3>${title}</h3><dl class="bt-help"></dl>`;
  section.querySelector('dl').append(...matched);list.append(section);
 }
 const extra=rows.filter(r=>!list.contains(r));list.querySelector('dl').append(...extra);
 heading.after(filter,list);
 for(const el of [...output.querySelectorAll(':scope > dl,:scope > h3')])el.remove();
 const input=filter.querySelector('input');
 const apply=()=>{
  const q=fold(input.value.trim());
  let found=0;
  for(const row of rows){row.hidden=!!q&&!fold(row.textContent+' '+row.closest('section').querySelector('h3').textContent).includes(q);if(!row.hidden)found++;}
  for(const section of list.children)section.hidden=!section.querySelector('dl>div:not([hidden])');
  filter.querySelector('span').textContent=found?found+' comandos':'Nenhum comando encontrado';
 };
 input.value=term;input.oninput=apply;filter.onsubmit=e=>{e.preventDefault();apply();};apply();
 if(view.pref.mode==='cli')filter.replaceChildren(document.createTextNode(term?filter.querySelector('span').textContent:'help mail · help arquivos · help mestre'));
}
