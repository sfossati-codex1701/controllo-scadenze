"use strict";
const icons = {
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  building:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h.01M15 7h.01M9 11h.01M15 11h.01M9 15h.01M15 15h.01M10 21v-3h4v3"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  calendarCheck:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m5 5 2 2 4-4"/>',
  file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8m-8 4h6"/>',
  archive:'<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9m-9 4h4"/>',
  bell:'<path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
  excel:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"/><path d="M8 12h8v6H8zm4 0v6m-4-3h8"/>',
  logout:'<path d="M10 17l5-5-5-5m5 5H3m9-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>',
  right:'<path d="m9 6 6 6-6 6"/>',left:'<path d="m15 6-6 6 6 6"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',upRight:'<path d="M6 18 18 6M8 6h10v10"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',
  search:'<circle cx="11" cy="11" r="6"/><path d="m20 20-5-5"/>',
  alert:'<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  edit:'<path d="m14 5 5 5M5 19l4-1 11-11a1.5 1.5 0 0 0 0-2l-1-1a1.5 1.5 0 0 0-2 0L6 15z"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',home:'<path d="m3 10 9-7 9 7v10H3zM9 20v-6h6v6"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
};
const labels = {
  dashboard: ["Dashboard", "grid"], scadenze: ["Scadenze", "file"], calendario: ["Calendario", "calendar"],
  aziende: ["Aziende", "building"], archivio: ["Archivio storico", "archive"],
  promemoria: ["Promemoria", "bell"], excel: ["Importa / Esporta", "excel"],
};
const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const fromHash = () => Object.hasOwn(labels, location.hash.slice(1)) ? location.hash.slice(1) : "dashboard";
const state = {page: fromHash(), data: null, auth: null, query: "", company: "", status: "", offset: 0, month: null, selected: null};
const dateFormat = new Intl.DateTimeFormat("it-IT", {day:"2-digit", month:"short", year:"numeric", timeZone:"UTC"});
const shortDate = new Intl.DateTimeFormat("it-IT", {day:"numeric", month:"long", timeZone:"UTC"});
const fullDate = new Intl.DateTimeFormat("it-IT", {weekday:"long", day:"numeric", month:"long", year:"numeric", timeZone:"UTC"});
const monthFormat = new Intl.DateTimeFormat("it-IT", {month:"long", year:"numeric", timeZone:"UTC"});
const money = new Intl.NumberFormat("it-IT", {style:"currency",currency:"EUR"});
const dateOf = value => new Date(`${value}T00:00:00Z`);
const iso = value => value.toISOString().slice(0,10);
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
const icon = (name, size = 17) => `<svg aria-hidden="true" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24">${icons[name] || icons.file}</svg>`;
const iconButton = (action, label, name, extra = "") => `<button type="button" class="icon-btn" data-action="${action}" aria-label="${label}" title="${label}" ${extra}>${icon(name,16)}</button>`;
const button = (action, label, name, primary = false, extra = "") => `<button type="button" class="btn${primary ? " btn-primary" : ""}" data-action="${action}" ${extra}>${icon(name,16)}${label}</button>`;
const link = (page, label) => `<a class="btn-link" href="#${page}">${label}${icon("arrow",14)}</a>`;
const companyOf = id => state.data.companies.find(company => company.id === id);
const difference = value => Math.round((dateOf(value) - dateOf(state.data.today)) / 86400000);
function statusOf(item) {
  if (item.completed) return ["green", "Completata"];
  const days = difference(item.due);
  if (days < 0) return ["red", "Scaduta"];
  if (days <= 7) return ["amber", "In scadenza"];
  return ["green", "In regola"];
}
const statusBadge = item => { const [tone,text] = statusOf(item); return `<span class="status tone ${tone}">${text}</span>`; };
const empty = text => `<div class="empty">${icon("calendar",21)}${text}</div>`;
async function api(url, method = "GET", data = null) {
  const headers = {};
  if (state.auth?.csrf) headers["X-CSRF-Token"] = state.auth.csrf;
  if (data && !(data instanceof FormData)) headers["Content-Type"] = "application/json";
  const response = await fetch(url,{method,headers,body:data ? (data instanceof FormData ? data : JSON.stringify(data)) : null});
  const payload = await response.json();
  if (!response.ok) {
    if (response.status === 401 && url !== "/api/login") {
      state.auth = {demo:state.auth?.demo};
      if (dialog.open) dialog.close();
      render();
    }
    throw new Error(payload.error || "Operazione non riuscita.");
  }
  return payload;
}
async function refresh() {
  state.data = await api("/api/data");
  state.month ||= new Date(Date.UTC(dateOf(state.data.today).getUTCFullYear(),dateOf(state.data.today).getUTCMonth(),1));
  render();
}
function toast(message) {
  const element = document.querySelector("#toast");
  element.textContent = message;
  element.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { element.hidden = true; },4000);
}
function navLink(page) {
  const [name, symbol] = labels[page];
  const unread = state.data.notifications.filter(item => !item.seen).length;
  return `<a class="nav-link${state.page === page ? " active" : ""}" href="#${page}" ${state.page === page ? 'aria-current="page"' : ""}>${icon(symbol,18)}${name}${page === "promemoria" && unread ? `<span class="nav-count">${unread}</span>` : ""}</a>`;
}
function shell(content) {
  const unread = state.data.notifications.some(item => !item.seen);
  return `<div class="shell">
    <aside class="sidebar" id="sidebar">
      <a href="#dashboard" class="brand"><img src="/static/logo.svg" alt=""><span><strong>Controllo Scadenze</strong><small>Famiglia Casadei</small></span></a>
      <nav aria-label="Navigazione principale">
        <p class="nav-label">PANORAMICA</p>
        ${["dashboard","scadenze","calendario","aziende"].map(navLink).join("")}
        <p class="nav-label secondary">GESTIONE</p>
        ${["archivio","promemoria","excel"].map(navLink).join("")}
      </nav>
      <div class="sidebar-footer">${state.auth.demo ? '<div class="demo-label">Ambiente dimostrativo</div>' : ""}
        <button type="button" class="nav-link" data-action="logout">${icon("logout",18)}Esci dall’area riservata</button>
      </div>
    </aside>
    <div class="workspace">
      <header class="topbar">
        <button type="button" class="icon-btn mobile-menu" data-action="menu" aria-label="Apri navigazione" aria-expanded="false" aria-controls="sidebar">${icon("menu",21)}</button>
        <div class="breadcrumb"><a href="#dashboard" aria-label="Vai alla dashboard">${icon("home",16)}</a><span class="crumb-arrow">${icon("right",12)}</span><strong>${labels[state.page][0]}</strong></div>
        <div class="top-actions">
          <span class="today">${icon("calendar",15)}${fullDate.format(dateOf(state.data.today))}</span>
          <a class="icon-btn bell" href="#promemoria" aria-label="${unread ? "Promemoria da leggere" : "Promemoria"}">${icon("bell",19)}${unread ? '<i class="ping"></i>' : ""}</a>
          <div class="profile"><span class="avatar" aria-hidden="true">FC</span><div><strong>Famiglia Casadei</strong><small>Area riservata</small></div></div>
        </div>
      </header>
      <main id="content" tabindex="-1">${content}</main>
    </div>
  </div>`;
}
function head(title, description, action = "", eyebrow = "") {
  return `<div class="page-head"><div>${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ""}<h1>${title}</h1><p>${description}</p></div>${action}</div>`;
}
const newDeadline = () => button("deadline","Nuova scadenza","plus",true);
function metrics() {
  const active = state.data.deadlines.filter(item => !item.completed);
  const completed = state.data.deadlines.length - active.length;
  const cards = [
    ["violet","calendar","Scadenze attive",active.length,"Totale da gestire","all"],
    ["red","alert","Scadute",active.filter(item=>statusOf(item)[0]==="red").length,"Da gestire subito","red"],
    ["amber","clock","In scadenza",active.filter(item=>statusOf(item)[0]==="amber").length,"Entro 7 giorni","amber"],
    ["green","check","Completate",completed,"Nell’archivio storico","archive"],
  ];
  return `<div class="metrics">${cards.map(([tone,symbol,title,count,note,target]) => `
    <button class="metric" type="button" data-action="metric" data-target="${target}">
      <span class="metric-top"><span class="metric-icon tone ${tone}">${icon(symbol,17)}</span>${title}</span>
      <span class="metric-arrow">${icon("upRight",14)}</span><strong>${count}</strong><small>${note}</small>
    </button>`).join("")}</div>`;
}
function companyOptions(selected) {
  return state.data.companies.map(company => `<option value="${company.id}" ${String(company.id) === String(selected) ? "selected" : ""}>${escape(company.name)}</option>`).join("");
}
function filters(archived) {
  return `<div class="filters">
    <div class="searchbox">${icon("search",16)}<input type="search" id="search" aria-label="Cerca scadenza" placeholder="Cerca scadenza…" value="${escape(state.query)}"></div>
    <select id="company-filter" aria-label="Filtra per azienda"><option value="">Tutte le aziende</option>${companyOptions(state.company)}</select>
    ${archived ? "" : `<select id="status-filter" aria-label="Filtra per stato"><option value="">Tutti gli stati</option>${[["red","Scadute"],["amber","In scadenza"],["green","In regola"]].map(([value,label])=>`<option value="${value}" ${state.status===value?"selected":""}>${label}</option>`).join("")}</select>`}
  </div>`;
}
function rows(archived, dashboard) {
  const query = state.query.trim().toLocaleLowerCase("it");
  const filtered = state.data.deadlines.filter(item => Boolean(item.completed) === archived
    && (!state.company || String(item.company_id) === state.company)
    && (!state.status || archived || statusOf(item)[0] === state.status)
    && (!query || `${item.title} ${companyOf(item.company_id)?.name ?? ""} ${item.category} ${item.notes}`.toLocaleLowerCase("it").includes(query)));
  if (archived) filtered.sort((a,b) => b.completed.localeCompare(a.completed) || b.due.localeCompare(a.due));
  const size = dashboard ? 6 : 12;
  state.offset = Math.max(0,Math.min(state.offset,Math.ceil(filtered.length/size)-1));
  const visible = filtered.slice(state.offset*size,(state.offset+1)*size);
  return `${visible.length ? `<div class="table-scroll"><table>
      <thead><tr><th scope="col">Scadenza</th><th scope="col">Azienda</th><th scope="col">Data</th>${dashboard ? "" : '<th scope="col">Categoria</th><th scope="col">Importo</th>'}<th scope="col">${archived ? "Completata il" : "Stato"}</th><th scope="col"><span aria-label="Azioni"></span></th></tr></thead>
      <tbody>${visible.map(item => `<tr><td><div class="title-cell"><span class="row-symbol">${icon("file",14)}</span><button type="button" data-action="deadline" data-id="${item.id}">${escape(item.title)}</button></div></td>
        <td class="company-text">${escape(companyOf(item.company_id)?.name)}</td>
        <td class="date-text">${dateFormat.format(dateOf(item.due))}</td>
        ${dashboard ? "" : `<td class="company-text">${escape(item.category)}</td><td class="date-text">${item.amount == null ? "—" : money.format(item.amount)}</td>`}
        <td>${archived ? `<span class="date-text">${dateFormat.format(dateOf(item.completed))}</span>` : statusBadge(item)}</td>
        <td>${iconButton("deadline","Modifica scadenza","edit",`data-id="${item.id}"`)}</td></tr>`).join("")}</tbody>
    </table></div>` : empty("Nessuna scadenza corrispondente.")}
    <div class="table-footer"><span>${visible.length ? `${state.offset*size+1}–${state.offset*size+visible.length} di ${filtered.length} scadenze` : "0 scadenze"}</span>
      <div class="pagination">${iconButton("prev-page","Pagina precedente","left",state.offset===0 ? "disabled" : "")}${iconButton("next-page","Pagina successiva","right",(state.offset+1)*size>=filtered.length ? "disabled" : "")}</div></div>`;
}
function deadlinePanel(archived = false, dashboard = false) {
  return `<section class="panel${dashboard ? "" : " full-table"}" aria-label="${archived ? "Scadenze archiviate" : "Elenco scadenze"}">
    <div class="panel-heading"><div><h2>${archived ? "Scadenze completate" : dashboard ? "Prossime scadenze" : "Scadenze attive"}</h2><p>${archived ? "Consulta e ripristina le scadenze concluse." : "Ordinate per data, dalle più urgenti."}</p></div>${dashboard ? link("scadenze","Vedi tutte") : ""}</div>
    ${filters(archived)}<div id="rows" aria-live="polite">${rows(archived,dashboard)}</div></section>`;
}
function calendar(large = false) {
  const month = state.month;
  const year = month.getUTCFullYear(), number = month.getUTCMonth();
  const start = (month.getUTCDay()+6)%7;
  const end = new Date(Date.UTC(year,number+1,0)).getUTCDate();
  const colors = new Map();
  const priority = {red:3,amber:2,green:1};
  for (const item of state.data.deadlines) {
    if (item.completed) continue;
    const [tone] = statusOf(item);
    if (!colors.has(item.due) || priority[tone] > priority[colors.get(item.due)]) colors.set(item.due,tone);
  }
  const days = Array.from({length:Math.ceil((start+end)/7)*7},(_,index) => {
    const day = new Date(Date.UTC(year,number,index-start+1));
    const key = iso(day);
    const isToday = key === state.data.today;
    const chosen = key === state.selected || !state.selected && isToday;
    const tone = colors.get(key);
    return `<button type="button" class="day${day.getUTCMonth()!==number?" outside":""}${isToday?" current":""}${chosen?" chosen":""}" data-action="day" data-date="${key}" aria-label="${fullDate.format(day)}${tone?", con scadenze":""}" aria-pressed="${chosen}" ${isToday?'aria-current="date"':""}>${day.getUTCDate()}${tone?`<i class="day-dot ${tone}"></i>`:""}</button>`;
  }).join("");
  return `<section class="panel${large?" calendar-large":""}">
    <div class="panel-heading"><div><h2>${large ? "Vista mensile" : "Calendario"}</h2></div>${large ? button("today","Oggi","calendar") : link("calendario","Apri")}</div>
    <div class="calendar">
      <div class="calendar-nav"><strong>${monthFormat.format(month)}</strong><div class="calendar-actions">${iconButton("prev-month","Mese precedente","left")}${iconButton("next-month","Mese successivo","right")}</div></div>
      <div class="week" aria-hidden="true">${["Lun","Mar","Mer","Gio","Ven","Sab","Dom"].map(day=>`<span>${day}</span>`).join("")}</div>
      <div class="days">${days}</div>
    </div>
    <div class="legend"><span><i class="red"></i>Scaduta</span><span><i class="amber"></i>In scadenza</span><span><i class="green"></i>In regola</span></div>
  </section>`;
}
function reminders(all = false) {
  const notifications = all ? state.data.notifications : state.data.notifications.slice(0,3);
  const unread = state.data.notifications.filter(item => !item.seen);
  return `<section class="panel">
    <div class="panel-heading"><div><h2>${all?"Tutti i promemoria":"Promemoria"}</h2>${all?`<p>${unread.length} da leggere</p>`:""}</div>
    ${all ? (unread.length ? button("read-all","Segna tutti come letti","check") : "") : link("promemoria","Vedi tutti")}</div>
    ${notifications.length ? `<ul class="reminder-list">${notifications.map(item => {
      const days = difference(item.due);
      const tone = days < 0 ? "red" : "amber";
      const text = days < 0 ? `Scaduta il ${shortDate.format(dateOf(item.due))}` : days === 0 ? "In scadenza oggi" : `In scadenza il ${shortDate.format(dateOf(item.due))}`;
      return `<li><button type="button" class="reminder-row" data-action="notification" data-id="${item.deadline_id}" data-notification="${item.id}"><span class="metric-icon tone ${tone}">${icon(days<0?"alert":"clock",15)}</span><span><strong>${escape(item.title)}</strong><small>${text}</small></span>${item.seen?"":'<i class="unread" aria-label="Da leggere"></i>'}${icon("right",14)}</button></li>`;
    }).join("")}</ul>` : empty("Non ci sono promemoria attivi.")}
  </section>`;
}
function dashboard() {
  return `${head("Dashboard","Monitora le scadenze e le attività delle tue aziende.",newDeadline(),"Panoramica")}
    ${metrics()}<div class="dashboard-grid">${deadlinePanel(false,true)}<div class="dashboard-aside">${calendar()}${reminders()}</div></div>`;
}
function agenda() {
  const selected = state.selected || state.data.today;
  const records = state.data.deadlines.filter(item=>item.due===selected && !item.completed);
  return `<section class="panel"><div class="panel-heading"><div><h2>${shortDate.format(dateOf(selected))}</h2><p>${records.length} ${records.length===1?"scadenza":"scadenze"}</p></div>${iconButton("deadline","Aggiungi scadenza per questo giorno","plus",`data-date="${selected}"`)}</div>
    ${records.length ? `<ul class="reminder-list">${records.map(item=>`<li><button type="button" class="reminder-row" data-action="deadline" data-id="${item.id}"><span class="metric-icon tone ${statusOf(item)[0]}">${icon("calendar",15)}</span><span><strong>${escape(item.title)}</strong><small>${escape(companyOf(item.company_id)?.name)} · ${statusOf(item)[1]}</small></span>${icon("right",14)}</button></li>`).join("")}</ul>` : empty("Nessuna scadenza per questo giorno.")}</section>`;
}
function companies() {
  return `${head("Aziende","Gestisci le aziende e consulta le relative scadenze.",button("company","Nuova azienda","plus",true))}
    <div class="company-grid">${state.data.companies.map(company => {
      const count = state.data.deadlines.filter(item=>item.company_id===company.id&&!item.completed).length;
      return `<article class="panel company-card"><span class="metric-icon tone ${company.color}">${icon("building",19)}</span>
        <h2>${escape(company.name)}</h2><p>${company.code?`${escape(company.code)} · `:""}${count} ${count===1?"scadenza attiva":"scadenze attive"}</p>
        <div class="company-actions">${button("company-list","Scadenze","calendar",false,`data-id="${company.id}"`)}${iconButton("company","Modifica azienda","edit",`data-id="${company.id}"`)}</div></article>`;
    }).join("") || empty("Aggiungi la prima azienda per iniziare.")}</div>`;
}
function excel() {
  return `${head("Importa / Esporta","Trasferisci le scadenze tramite file Excel.")}
    <section class="panel excel-panel"><h2>Importa scadenze</h2><p>Usa il modello .xlsx e indica i nomi delle aziende già registrate. Le righe duplicate vengono ignorate.</p>
      <div class="actions"><a class="btn" href="/api/excel?modello=1">${icon("download",16)}Scarica modello</a>${button("import","Carica file Excel","upload",true)}</div></section>
    <section class="panel excel-panel"><h2>Esporta scadenze</h2><p>Scarica le scadenze attive e quelle dell’archivio storico in un unico file.</p>
      <a class="btn" href="/api/excel">${icon("download",16)}Scarica file Excel</a></section>`;
}
function loginView() {
  return `<main class="login-layout" id="content"><section class="panel login-card"><img width="48" height="48" src="/static/logo.svg" alt="">
    <h1>Controllo Scadenze</h1><p>Accedi all’area riservata della Famiglia Casadei.</p>
    <form id="login-form"><label class="field">Nome utente<input name="username" autocomplete="username" required></label>
    <label class="field">Password<input type="password" name="password" autocomplete="current-password" required></label>
    <p class="form-error" role="alert" hidden></p><button class="btn btn-primary" type="submit">Accedi ${icon("arrow",15)}</button>
    ${state.auth.demo ? button("demo-login","Accedi alla demo","grid") : ""}</form></section></main>`;
}
function render() {
  if (!state.auth?.user) { app.innerHTML = loginView(); return; }
  const pages = {
    dashboard, scadenze:()=>`${head("Scadenze","Cerca, filtra e aggiorna le scadenze delle tue aziende.",newDeadline())}${deadlinePanel()}`,
    calendario:()=>`${head("Calendario","Seleziona un giorno per vedere le scadenze previste.",newDeadline())}<div class="calendar-layout">${calendar(true)}${agenda()}</div>`,
    aziende:companies, archivio:()=>`${head("Archivio storico","Consulta lo storico delle scadenze completate.")}${deadlinePanel(true)}`,
    promemoria:()=>`${head("Promemoria","Controlla gli avvisi automatici delle prossime scadenze.")}${reminders(true)}`, excel,
  };
  app.innerHTML = shell(pages[state.page]());
}
function move(page, options = {}) {
  state.page = page;
  Object.assign(state,{query:"",company:"",status:"",offset:0},options);
  if (location.hash !== `#${page}`) history.pushState(null,"",`#${page}`);
  render();
}


function field(label, control, full = false) {
  const name = control.match(/name="([a-z_]+)"/)[1];
  const id = `field-${name}`;
  return `<div class="field${full?" wide":""}"><label for="${id}">${label}</label>${control.replace(/^(<\w+)/, `$1 id="${id}"`)}</div>`;
}
function modal(title, body) {
  dialog.setAttribute("aria-labelledby","dialog-title");
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2>${iconButton("close","Chiudi","close")}</div><div class="dialog-body">${body}</div>`;
  if (!dialog.open) dialog.showModal();
}
const errors = '<p class="form-error" role="alert" hidden></p>';
const cancel = '<button type="button" class="btn" data-action="close">Annulla</button>';
const save = '<button type="submit" class="btn btn-primary">Salva</button>';
function deadlineForm(id, due = null) {
  const item = state.data.deadlines.find(record=>record.id===id);
  if (!state.data.companies.length) {
    modal("Nuova scadenza",`<p class="empty">Aggiungi un’azienda prima di creare una scadenza.</p><div class="dialog-actions">${button("company","Nuova azienda","plus",true)}</div>`);
    return;
  }
  modal(item?"Modifica scadenza":"Nuova scadenza",`<form id="deadline-form" data-id="${item?.id ?? ""}">
    <div class="field-grid">
      ${field("Titolo",`<input name="title" maxlength="150" value="${escape(item?.title)}" required autofocus>`,true)}
      ${field("Azienda",`<select name="company_id" required><option value="">Seleziona azienda</option>${companyOptions(item?.company_id ?? state.company)}</select>`)}
      ${field("Categoria",`<select name="category" required><option value="">Seleziona categoria</option>${state.data.categories.map(category=>`<option ${item?.category===category?"selected":""}>${escape(category)}</option>`).join("")}</select>`)}
      ${field("Data di scadenza",`<input type="date" name="due" value="${escape(item?.due ?? due ?? state.data.today)}" required>`)}
      ${field("Importo (€)",`<input type="number" name="amount" min="0" max="1000000000" step="0.01" value="${escape(item?.amount)}">`)}
      ${field("Promemoria (giorni prima)",`<input type="number" name="lead" min="0" max="365" value="${item?.lead ?? 7}" required>`)}
      ${field("Note",`<textarea name="notes" rows="3" maxlength="2000">${escape(item?.notes)}</textarea>`,true)}
    </div>${errors}
    <div class="dialog-actions">${item?`<button type="button" class="btn complete" data-action="complete" data-id="${item.id}" data-completed="${Boolean(item.completed)}">${icon(item.completed?"archive":"check",16)}${item.completed?"Ripristina":"Completa"}</button>`:""}${cancel}${save}</div></form>`);
}
function companyForm(id) {
  const company = companyOf(id);
  modal(company?"Modifica azienda":"Nuova azienda",`<form id="company-form" data-id="${company?.id ?? ""}"><div class="field-grid">
    ${field("Nome azienda",`<input name="name" maxlength="100" value="${escape(company?.name)}" required autofocus>`,true)}
    ${field("Codice interno",`<input name="code" maxlength="40" value="${escape(company?.code)}">`,true)}
    </div>${errors}<div class="dialog-actions">${cancel}${save}</div></form>`);
}
function importForm() {
  modal("Importa file Excel",`<form id="import-form">${field("File Excel (.xlsx)",'<input type="file" name="file" accept=".xlsx" required>')}${errors}
    <div class="dialog-actions">${cancel}<button type="submit" class="btn btn-primary">${icon("upload",16)}Importa</button></div></form>`);
}
function updateRows() {
  const output = document.querySelector("#rows");
  if (output) output.innerHTML = rows(state.page==="archivio",state.page==="dashboard");
}
function menu() {
  const sidebar = document.querySelector("#sidebar");
  const open = sidebar.classList.toggle("visible");
  document.querySelector(".mobile-menu").setAttribute("aria-expanded",String(open));
  if (open) sidebar.insertAdjacentHTML("afterend",'<button class="scrim" type="button" data-action="menu" aria-label="Chiudi navigazione"></button>');
  else document.querySelector(".scrim")?.remove();
}
async function signIn(values) {
  state.auth = await api("/api/login","POST",values);
  await refresh();
}
const actionHandlers = {
  menu, close:()=>dialog.close(),
  logout:async()=>{ await api("/api/logout","POST",{}); state.auth={demo:state.auth.demo}; state.data=null; move("dashboard"); },
  "demo-login":()=>signIn({username:"famiglia",password:"Casadei-demo-2026"}),
  deadline:target=>deadlineForm(Number(target.dataset.id),target.dataset.date),
  company:target=>companyForm(Number(target.dataset.id)),
  import:importForm,
  "company-list":target=>move("scadenze",{company:target.dataset.id}),
  metric:target=>{
    const value = target.dataset.target;
    if (value==="archive") move("archivio");
    else move("scadenze",{status:value==="all"?"":value});
  },
  "prev-page":()=>{state.offset--; updateRows();},
  "next-page":()=>{state.offset++; updateRows();},
  "prev-month":()=>changeMonth(-1), "next-month":()=>changeMonth(1),
  today:()=>selectDay(state.data.today),
  day:target=>selectDay(target.dataset.date),
  "read-all":async()=>{
    await api("/api/notifications/read","POST",{ids:state.data.notifications.filter(item=>!item.seen).map(item=>item.id)});
    await refresh();
    toast("Promemoria segnati come letti.");
  },
  notification:async target=>{
    await api("/api/notifications/read","POST",{ids:[Number(target.dataset.notification)]});
    await refresh();
    deadlineForm(Number(target.dataset.id));
  },
  complete:async target=>{
    const completed = target.dataset.completed !== "true";
    await api(`/api/deadlines/${target.dataset.id}/complete`,"POST",{completed});
    dialog.close();
    await refresh();
    toast(completed?"Scadenza spostata nell’archivio.":"Scadenza ripristinata.");
  },
};
function changeMonth(offset) {
  state.month = new Date(Date.UTC(state.month.getUTCFullYear(),state.month.getUTCMonth()+offset,1));
  render();
  document.querySelector(`[data-action="${offset < 0 ? "prev-month" : "next-month"}"]`)?.focus();
}
function selectDay(value) {
  state.selected = value;
  const day = dateOf(value);
  state.month = new Date(Date.UTC(day.getUTCFullYear(),day.getUTCMonth(),1));
  if (state.page==="dashboard") move("calendario");
  else render();
  document.querySelector(`[data-date="${value}"].day`)?.focus();
}
document.addEventListener("click", async event => {
  const target = event.target.closest("[data-action]");
  if (!target || target.disabled) return;
  const handler = actionHandlers[target.dataset.action];
  if (!handler) return;
  target.disabled = true;
  try { await handler(target); }
  catch (error) { toast(error.message); }
  finally { target.disabled = false; }
});
window.addEventListener("hashchange",()=>move(fromHash()));
window.addEventListener("popstate",()=>{const page=fromHash(); if (state.page!==page) move(page);});
document.addEventListener("keydown",event=>{
  if (event.key==="Escape" && document.querySelector("#sidebar.visible")) menu();
});
document.addEventListener("input",event=>{
  if (event.target.id!=="search") return;
  state.query=event.target.value;
  state.offset=0;
  updateRows();
});
document.addEventListener("change",event=>{
  const fieldName = {"company-filter":"company","status-filter":"status"}[event.target.id];
  if (!fieldName) return;
  state[fieldName]=event.target.value;
  state.offset=0;
  updateRows();
});
document.addEventListener("submit",async event=>{
  const form=event.target;
  const data = new FormData(form);
  const values = Object.fromEntries(data);
  const id = form.dataset.id;
  const errorOutput = form.querySelector(".form-error");
  if (!errorOutput) return;
  event.preventDefault();
  errorOutput.hidden=true;
  const submit = form.querySelector('[type="submit"]');
  submit.disabled=true;
  try {
    let message;
    if (form.id==="login-form") { await signIn(values); return; }
    if (form.id==="deadline-form") {
      await api(id ? `/api/deadlines/${id}` : "/api/deadlines", id?"PUT":"POST",values);
      message = id?"Scadenza aggiornata.":"Scadenza aggiunta.";
    } else if (form.id==="company-form") {
      await api(id ? `/api/companies/${id}` : "/api/companies", id?"PUT":"POST",values);
      message = id?"Azienda aggiornata.":"Azienda aggiunta.";
    } else if (form.id==="import-form") {
      const result = await api("/api/excel","POST",data);
      message = `Righe importate: ${result.imported}. Duplicati ignorati: ${result.skipped}.`;
    }
    dialog.close();
    await refresh();
    toast(message);
  } catch (error) {
    errorOutput.textContent=error.message;
    errorOutput.hidden=false;
  } finally { submit.disabled=false; }
});
async function start() {
  try {
    state.auth = await api("/api/session");
    if (state.auth.user) await refresh();
    else render();
  } catch (error) {
    if (!state.auth || state.auth.user) app.innerHTML = `<div class="loading" role="alert">${escape(error.message)}</div>`;
  }
}
start();
