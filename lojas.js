'use strict';
// Tabelas compartilhadas das lojas (nome + senha) e sincronização com a nuvem. Usa as funções do app.js.
(function () {
  const LS = 'nce-nuvem';
  let cfg = {};
  try { cfg = JSON.parse(localStorage.getItem(LS)) || {}; } catch { /* sem armazenamento */ }
  cfg.tabelas = cfg.tabelas || []; cfg.usuario = cfg.usuario || ''; cfg.atual = cfg.atual || 'local';
  const gravar = () => { try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch { /* ignora */ } };
  const tabAtual = () => cfg.tabelas.find(t => t.tid === cfg.atual) || null;
  const dataBR = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); };

  const LIMITE_OFFLINE = 72 * 3600 * 1000; // sem confirmar o acesso na nuvem por mais que isso: pede para conectar
  const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const dataHora = t => { const d = new Date(t); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} às ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const hora = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  const mesmoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const lerLog = tid => { try { return JSON.parse(localStorage.getItem('nce-log-' + tid)) || []; } catch { return []; } };
  const gravarLog = (tid, v) => { try { localStorage.setItem('nce-log-' + tid, JSON.stringify(v)); } catch { /* cheio: ignora */ } };
  async function limparLocal(tid) {
    const lista = await todosDe(tid); if (!lista.length) return;
    const w = db.transaction('itens', 'readwrite'), s = w.objectStore('itens'); // a transação só abre depois de ler (senão fecha antes de apagar)
    lista.forEach(i => s.delete(i.id));
    await new Promise(r => { w.oncomplete = r; w.onerror = r; });
  }

  let be = null, beKey = '';
  const okCfg = c => c && c.apiKey && c.projectId ? c : null;
  const FB_PADRAO = { apiKey: 'AIzaSyA2YVI0SR8npgbbx8AsprVnkNnHbbevIf4', projectId: 'consulta-produto-1168a' }; // cópia da conexão, caso nuvem-config.js não chegue
  const fbCfg = () => okCfg(cfg.fb) || okCfg(window.NUVEM_CONFIG) || FB_PADRAO;
  function backend() {
    if (window.NUVEM_BACKEND) return window.NUVEM_BACKEND;
    const c = fbCfg(); if (!c) return null;
    const k = c.apiKey + '|' + c.projectId;
    if (k !== beKey) { be = Nuvem.Firestore(c); beKey = k; }
    return be;
  }

  /* ---------- patentes: vendedor, supervisor de vendas externas e administrador ---------- */
  const CARGOS = { vendedor: 'Vendedor', supervisor: 'Supervisor Vendas Externas', adm: 'Administrador' };
  function papel() { return cfg.admin ? (cfg.visao || 'adm') : (cfg.cargo === 'supervisor' ? 'supervisor' : 'vendedor'); }
  function pintarPapel() {
    const p = papel(), cl = document.body.classList;
    cl.toggle('is-admin', p === 'adm'); cl.toggle('p-sup', p === 'adm' || p === 'supervisor');
    const b = $('#tagBtn'); if (b) { b.hidden = !cfg.vendedor; b.textContent = '🏷 ' + (CARGOS[p] || '') + (cfg.admin && p !== 'adm' ? ' (teste)' : ''); }
    if (window.Vendas) window.Vendas.aoMudarPapel();
  }
  /* ---------- faixa no topo e na busca ---------- */
  function pintar() {
    const t = tabAtual();
    $('#lojaBtn').textContent = t ? '🏬 ' + t.nome : '📍 Só neste aparelho';
    pintarAviso(); pintarPapel();
    const i = $('#lojaInfo');
    if (!t) { i.hidden = true; return; }
    const m = t.meta || {};
    i.hidden = false; setTimeout(() => window.pintarDia(), 0);
    i.innerHTML = `<span class="tag2 loja">🏷 ${esc(t.nome)}</span> <span class="tag2 dia" id="tagDia"></span> ` + (m.rotulo ? ` · ${esc(m.rotulo)}${m.rotuloPor ? ' (por ' + esc(m.rotuloPor) + ')' : ''}` : '') + '<br>' +
      (t.erro ? `<span class="erro">⚠ ${esc(t.erro)}</span>` : t.sync ? 'sincronizado às ' + new Date(t.sync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'ainda não sincronizado');
  }
  // etiqueta "atualizada em": o dia mais recente entre os itens da tabela
  window.pintarDia = async () => {
    const e = $('#tagDia'); if (!e || cfg.atual === 'local') return;
    const dias = (await todos()).map(i => i.dia).filter(Boolean).sort();
    e.textContent = dias.length ? '📅 atualizada em ' + diaBR(dias[dias.length - 1]) : '📅 sem atualização ainda';
  };
  window.prepararRotulo = () => {
    const compart = cfg.atual !== 'local';
    $('#rotuloBox').hidden = !compart;
    if (compart && !$('#rotulo').value) $('#rotulo').value = Nuvem.rotuloPadrao();
  };

  /* ---------- sincronização ---------- */
  let problemaNuvem = false;
  let sincronizando = false, pedir = false, tSync = null;
  let pedirAplicar = false;
  async function sync(manual, aplicar) {
    const t = tabAtual(); if (!t) return;
    const b = backend();
    if (!b) { t.erro = 'Configure a conexão com a nuvem (⚙️ na tela das lojas).'; pintar(); return; }
    if (sincronizando) { pedir = true; if (aplicar) pedirAplicar = true; return; }
    sincronizando = true;
    const tid = t.tid;
    try {
      await salvarAgora();
      const meta0 = await b.obterMeta(tid);
      if (await controle(t, meta0)) return; // acesso encerrado pelo administrador
      if (cfg.vendedor && !cfg.admin) {
        try { const u = await b.obterUsuario(tid, cfg.vendedor.cod); if (u && u.bloqueado) { await encerrar(t, 'Seu acesso foi bloqueado pelo administrador.'); return; } if (u && (u.cargo || 'vendedor') !== (cfg.cargo || 'vendedor')) { cfg.cargo = u.cargo || 'vendedor'; gravar(); pintarPapel(); } } catch { /* sem a regra "usuarios" na nuvem: segue */ }
      }
      if (cfg.vendedor && (!t.regEm || Date.now() - t.regEm > 3600000)) await registrar(t, b);
      if (window.Vendas) { try { await window.Vendas.flush(); } catch { /* tenta de novo na próxima */ } }
      const emEm = (meta0 && meta0.rotuloEm) || '';
      const primeira = t.visto === undefined;
      const nova = !primeira && emEm !== t.visto;           // saiu tabela nova e este aparelho ainda não atualizou
      const receber = !nova || !!aplicar;                    // tabela nova só entra quando o vendedor toca em "Atualizar tabela"
      const eraAutor = !!t.rotuloPendente;
      const loja = {
        listar: () => todosDe(tid),
        atualizar: async (id, fn) => { const r = await req(tx().get(id)); if (r) { fn(r); await req(tx('readwrite').put(r)); } },
        adicionar: item => req(tx('readwrite').add({ ...item, tid }))
      };
      const rel = await Nuvem.sincronizar({ backend: b, tid, quem: cfg.usuario || '?', loja, estado: t, receber });
      try { t.meta = await b.obterMeta(tid) || t.meta; } catch { /* só informativo */ }
      t.erro = ''; t.sync = Date.now();
      if (eraAutor) { t.visto = (t.meta && t.meta.rotuloEm) || ''; t.pendente = false; }
      else if (nova && !receber) t.pendente = true;
      else {
        if (nova || primeira) {
          if (nova && rel.detalhes.length) {
            const L = lerLog(tid); L.unshift({ t: Date.now(), em: emEm, rotulo: meta0.rotulo || '', por: meta0.rotuloPor || '', itens: rel.detalhes.slice(0, 600), total: rel.detalhes.length }); gravarLog(tid, L.slice(0, 6));
          } else if (nova) { const L = lerLog(tid); L.unshift({ t: Date.now(), em: emEm, rotulo: meta0.rotulo || '', por: meta0.rotuloPor || '', itens: [], total: 0 }); gravarLog(tid, L.slice(0, 6)); }
          t.visto = emEm; if (aplicar) t.avisoFechado = '';
        }
        t.pendente = false;
      }
      gravar();
      if (cfg.atual === tid) { pintar(); await atualizarTela(); }
      if (aplicar) toast(rel.detalhes.length ? `Tabela atualizada: ${rel.detalhes.length} alterações. Veja o log em Tabela.` : 'Tabela atualizada (nada mudou neste aparelho)');
      else if (rel.enviados) toast(`Enviado para a loja: ${rel.mudancas} alterações em ${rel.enviados} produtos`);
      else if (rel.recebidos) toast(`${rel.recebidos} produtos atualizados` + (rel.outros.length ? ' por ' + rel.outros.join(', ') : ''));
      else if (manual) toast('Tudo em dia');
    } catch (e) {
      t.erro = e.offline ? 'Sem internet: as alterações ficam guardadas e seguem quando voltar.' : (e.message || String(e));
      gravar(); pintar(); if (manual) toast(t.erro);
      verificarValidade();
    } finally {
      sincronizando = false;
      if (pedir) { pedir = false; const ap = pedirAplicar; pedirAplicar = false; setTimeout(() => sync(false, ap), 500); }
    }
  }

  /* ---------- controle remoto: o administrador pode apagar a tabela de todos ou bloquear a loja ---------- */
  async function encerrar(t, msg) {
    await limparLocal(t.tid);
    try { localStorage.removeItem('nce-log-' + t.tid); localStorage.removeItem('nce-dig-' + t.tid); } catch { /* ignora */ }
    cfg.tabelas = cfg.tabelas.filter(x => x.tid !== t.tid);
    delete cfg.vendedor; cfg.usuario = ''; cfg.atual = 'local'; tidAtual = 'local'; gravar();
    pintar(); await buscar(); renderTabela();
    mostrarBloqueio('Acesso encerrado', msg, () => { window.verificarAcesso && window.verificarAcesso(); return true; }, 'Entendi');
  }
  // devolve true quando o acesso foi encerrado (a sincronização deve parar)
  async function controle(t, m) {
    const adm = !!cfg.admin;
    if (m === null) { if (adm) return false; await encerrar(t, 'Esta tabela foi removida pelo administrador.'); return true; }
    t.bloqueada = m.ativa === 'nao';
    if (t.bloqueada && !adm) { await encerrar(t, m.aviso || 'O acesso a esta loja foi encerrado pelo administrador.'); return true; }
    if ((m.reset || '') !== (t.reset || '')) {
      await limparLocal(t.tid); t.cursor = null; t.reset = m.reset || ''; delete t.visto; t.pendente = false;
      try { localStorage.removeItem('nce-log-' + t.tid); } catch { /* ignora */ }
      gravar(); toast('A tabela foi apagada pelo administrador. Aguarde a tabela nova.');
      if (cfg.atual === t.tid) { await buscar(); renderTabela(); }
    }
    return false;
  }
  // sem confirmar o acesso na nuvem por muito tempo (aparelho offline ou projeto removido): pede para conectar
  function verificarValidade() {
    const t = tabAtual(); if (!t || cfg.admin || !t.sync) return;
    if (Date.now() - t.sync > LIMITE_OFFLINE) {
      mostrarBloqueio('Conexão necessária', 'Este aparelho está há mais de 3 dias sem confirmar o acesso. Conecte-se à internet para continuar usando.', async () => {
        await sync(true); const x = tabAtual(); return !!x && Date.now() - (x.sync || 0) < LIMITE_OFFLINE;
      }, 'Tentar de novo');
    }
  }
  function mostrarBloqueio(titulo, msg, acao, botao) {
    $('#blTitulo').textContent = titulo; $('#blMsg').textContent = msg; $('#blOk').textContent = botao || 'OK';
    $('#bloqueio').hidden = false; document.body.style.overflow = 'hidden';
    $('#blOk').onclick = async () => { $('#blOk').disabled = true; let ok = true; try { ok = acao ? await acao() : true; } catch { ok = false; } $('#blOk').disabled = false; if (ok) { $('#bloqueio').hidden = true; document.body.style.overflow = ''; } };
  }

  /* ---------- aviso "Tabela atualizada" e logs ---------- */
  async function pintarAviso() {
    const el = $('#aviso'), t = tabAtual();
    if (!el) return;
    if (!t || cfg.atual === 'local') { el.hidden = true; return; }
    const m = t.meta || {}, quando = m.rotuloEm ? dataHora(m.rotuloEm) : '';
    let diaTab = ''; try { const ds = (await todos()).map(i => i.dia).filter(Boolean).sort(); if (ds.length) diaTab = diaBR(ds[ds.length - 1]); } catch { /* sem o dia */ }
    const diaNova = (m.rotulo || '').replace(/^Tabela de\s*/i, '');
    if (cfg.admin && t.bloqueada) { el.hidden = false; el.className = 'aviso pend'; el.innerHTML = '🔒 <b>Loja bloqueada</b> para os vendedores (você, administrador, continua com acesso).'; return; }
    if (t.pendente) { el.hidden = false; el.className = 'aviso pend'; el.innerHTML = `<div>📢 <b>Nova tabela disponível</b><br><small>${diaNova ? '📅 Tabela de ' + esc(diaNova) + ' · ' : ''}atualizada em ${esc(quando)}${m.rotuloPor ? ' · por ' + esc(m.rotuloPor) : ''}</small></div><button id="avAtualizar" class="btn primary">Atualizar tabela</button>`; return; }
    if (quando && t.avisoFechado !== m.rotuloEm) { el.hidden = false; el.className = 'aviso ok'; el.innerHTML = `<div>✅ <b>Tabela atualizada</b><br><small>${diaTab ? '📅 Tabela de ' + esc(diaTab) + ' · ' : ''}atualizada em ${esc(quando)}</small></div><span><button id="avLog" class="mini">Ver o que mudou</button> <button id="avFechar" class="mini" aria-label="Fechar aviso">✕</button></span>`; return; }
    el.hidden = true;
  }
  $('#aviso').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const t = tabAtual(); if (!t) return;
    if (b.id === 'avAtualizar') { b.disabled = true; b.textContent = 'Atualizando…'; await sync(true, true); }
    else if (b.id === 'avFechar') { t.avisoFechado = (t.meta && t.meta.rotuloEm) || ''; gravar(); pintarAviso(); }
    else if (b.id === 'avLog') { document.querySelector('nav button[data-tab="tabela"]').click(); setTimeout(() => $('#logUpd').scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); }
  });
  const NOME_CAMPO = { novo: 'Produto novo', qtd: 'Saldo', preco: 'Preço', g1: 'Seguro 1 ano', g2: 'Seguro 2 anos', nome: 'Descrição', cor: 'Cor', grupo: 'Grupo', defeito: 'Quebrados', vend: 'Vendidos' };
  const agrupar = itens => {
    const c = {}; itens.forEach(i => { c[i.campo] = (c[i.campo] || 0) + 1; });
    const p = [['novo', '🆕 novos'], ['qtd', '📦 saldos'], ['preco', '💲 preços'], ['g1', '🛡 seguro 1 ano'], ['g2', '🛡 seguro 2 anos'], ['nome', '✏️ descrições'], ['grupo', 'grupos'], ['cor', 'cores'], ['defeito', 'quebrados'], ['vend', 'vendidos']];
    return p.filter(([k]) => c[k]).map(([k, n]) => `<span class="tag2">${c[k]} ${n}</span>`).join(' ');
  };
  window.renderLogs = async () => {
    const a = $('#logUpd'), d = $('#logDia'), t = tabAtual();
    if (!a || !d) return;
    if (!t || cfg.atual === 'local') { a.hidden = d.hidden = true; return; }
    a.hidden = d.hidden = false;
    const L = lerLog(t.tid);
    a.innerHTML = '<b>📋 Log da atualização</b>' + (L.length ? L.map((x, k) => `<details class="logu"${k === 0 ? ' open' : ''}><summary>${esc(dataHora(x.t))}${x.por ? ' · tabela de ' + esc(x.por) : ''} · <b>${x.total} alterações</b></summary>
        <div class="tags">${agrupar(x.itens)}${x.total > x.itens.length ? ` <small>(mostrando ${x.itens.length})</small>` : ''}</div>
        ${x.itens.length ? x.itens.map(i => `<div class="mud"><b>${esc(i.nce)}</b> ${esc(String(i.nome || '').slice(0, 44))}<br>${i.campo === 'novo' ? '🆕 produto novo' : `${esc(NOME_CAMPO[i.campo] || i.campo)}: <small>${esc(i.de || '—')}</small> → <b>${esc(i.para || '—')}</b>`}</div>`).join('') : '<p class="hint">Nada mudou neste aparelho.</p>'}</details>`).join('')
      : '<p class="hint">Quando sair tabela nova e você tocar em "Atualizar tabela", o que mudou aparece aqui (produtos novos, preços, saldos e seguros).</p>');
    const kd = window.__logK || 0, alvo0 = new Date(); alvo0.setDate(alvo0.getDate() - kd);
    const sel = '<select id="logDiaSel">' + [0, 1, 2, 3, 4, 5, 6].map(k => { const x = new Date(); x.setDate(x.getDate() - k); return `<option value="${k}"${k === kd ? ' selected' : ''}>${k === 0 ? 'Hoje' : k === 1 ? 'Ontem' : x.toLocaleDateString('pt-BR', { weekday: 'long' })} · ${x.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</option>`; }).join('') + '</select>';
    const cab = `<b>📅 Movimentações (todos)</b> ${sel} <button id="logDiaAtualizar" class="mini">atualizar</button>`;
    d.innerHTML = cab + '<p class="hint">Carregando…</p>';
    const b = backend(); if (!b) return;
    try {
      const h = await b.listarHistorico(t.tid, 400), hoje = alvo0, mv = [];
      h.filter(x => !x.rotulo && mesmoDia(new Date(x.t), hoje)).forEach(x => x.mudancas.filter(m => m.campo === 'defeito' || m.campo === 'vend').forEach(m => {
        const dl = (parseInt(m.para, 10) || 0) - (parseInt(m.de, 10) || 0); if (dl) mv.push({ t: x.t, quem: x.quem, nce: m.nce, nome: m.nome, campo: m.campo, dl });
      }));
      mv.sort((p, q) => (p.t < q.t ? 1 : -1));
      const soma = c => mv.filter(m => m.campo === c && m.dl > 0).reduce((s, m) => s + m.dl, 0);
      d.innerHTML = cab +
        (mv.length ? `<div class="tags"><span class="tag2">🛒 ${soma('vend')} vendidos</span> <span class="tag2">💥 ${soma('defeito')} quebrados</span></div>` +
          mv.slice(0, 200).map(m => `<div class="mud"><small>${esc(hora(m.t))} · ${esc(m.quem)}</small><br><b>${esc(m.nce)}</b> ${esc(String(m.nome || '').slice(0, 44))}<br>${m.campo === 'vend' ? '🛒 Vendido' : '💥 Quebrado'}: <b>${m.dl > 0 ? '+' + m.dl : m.dl}</b></div>`).join('')
          : '<p class="hint">Nada de venda nem quebrado marcado nesse dia. Dentro do produto, toque em + em "Vendidos" ou "Quebrados".</p>');
    } catch (e) { d.innerHTML = `<b>📅 Movimentações de hoje</b> <button id="logDiaAtualizar" class="mini">atualizar</button><p class="hint erro">${e.offline ? 'Sem internet para carregar.' : 'Não consegui carregar: ' + esc(e.message || e)}</p>`; }
  };
  document.addEventListener('click', e => { if (e.target.id === 'logDiaAtualizar') window.renderLogs(); });
  document.addEventListener('change', e => { if (e.target.id === 'logDiaSel') { window.__logK = parseInt(e.target.value, 10) || 0; window.renderLogs(); } });
  // recarrega a tela com o que chegou da nuvem, sem atropelar o que você está digitando
  async function atualizarTela() {
    await buscar();
    if (atual && !$('#sheet').hidden) {
      const f = (await todos()).find(i => i.id === atual.id);
      if (f) {
        [['#fPreco', 'preco'], ['#fG1', 'g1'], ['#fG2', 'g2']].forEach(([s, k]) => {
          if (document.activeElement !== $(s)) { atual[k] = f[k]; $(s).value = f[k] || ''; }
        });
        atual.qtd = f.qtd; atual.defeito = f.defeito || 0; atual.vend = f.vend || 0; atual.nome = f.nome; $('#shNome').textContent = f.nome || '(sem descrição)';
        renderEstoque(); $('#estCard').hidden = !atual.qtd && !atual.defeito && !atual.vend;
        if (!$('#simBox').hidden) { renderGarantias(); renderSim(); }
      }
    }
    if ($('#tab-tabela').classList.contains('active')) renderTabela();
  }
  aposMudar = origem => {
    if (cfg.atual === 'local' || sincronizando) return;
    const t = tabAtual();
    if (origem === 'scan' && t) {
      t.rotuloPendente = ($('#rotulo').value || '').trim() || Nuvem.rotuloPadrao(); gravar();
      $('#rotulo').value = '';
    }
    clearTimeout(tSync); tSync = setTimeout(() => sync(), 700);
  };

  async function trocar(tid) {
    await salvarAgora();
    cfg.atual = tid; gravar(); tidAtual = tid;
    pintar(); $('#rotulo').value = ''; prepararRotulo();
    await buscar();
    if ($('#tab-tabela').classList.contains('active')) renderTabela();
    if (tid !== 'local') sync(true);
  }

  /* ---------- tela das lojas ---------- */
  function lojasMsg(t, erro) { const m = $('#lMsg'); m.textContent = t || ''; m.className = 'hint' + (erro ? ' erro' : ''); }
  function renderLojas() {
    $('#lojasLista').innerHTML =
      `<div class="card"><button class="btn chip${cfg.atual === 'local' ? ' on' : ''}" data-sel="local">📍 Só neste aparelho (pessoal)</button></div>` +
      cfg.tabelas.map(t => `<div class="card"><button class="btn chip${cfg.atual === t.tid ? ' on' : ''}" data-sel="${esc(t.tid)}">🏬 ${esc(t.nome)}</button>
        <div class="hint">${t.meta && t.meta.rotulo ? esc(t.meta.rotulo) + (t.meta.rotuloPor ? ' (por ' + esc(t.meta.rotuloPor) + ')' : '') : 'sem atualização ainda'}${t.erro ? '<br><span class="erro">⚠ ' + esc(t.erro) + '</span>' : ''}</div>
        <button class="mini" data-hist="${esc(t.tid)}">ver histórico</button> <button class="mini" data-sync="${esc(t.tid)}">sincronizar agora</button> <button class="mini" data-sair="${esc(t.tid)}">sair desta tabela</button></div>`).join('');
    $('#lUsuario').value = cfg.usuario;
    const c = fbCfg();
    $('#fbMsg').textContent = c ? 'Conectado ao projeto: ' + c.projectId : 'Ainda não configurado.';
    $('#fbMsg').className = 'hint' + (c ? '' : ' erro');
    // com a conexão já embutida no app (nuvem-config.js) o vendedor nem vê esse quadro; ele só reaparece se der erro
    const embutida = !!(window.NUVEM_CONFIG && window.NUVEM_CONFIG.apiKey && !cfg.fb);
    $('#nuvemCfg').hidden = embutida && !problemaNuvem;
    if (!c) $('#nuvemCfg').open = true;
  }
  function abrir(el) {
    el.hidden = false; el.scrollTop = 0; document.body.style.overflow = 'hidden';
    history.pushState({ loja: el.id }, '');
  }
  function fechar(el) { el.hidden = true; if ($('#lojas').hidden && $('#hist').hidden && $('#sheet').hidden && $('#novo').hidden) document.body.style.overflow = ''; }
  addEventListener('popstate', () => {
    if (!$('#hist').hidden) fechar($('#hist'));
    else if (!$('#lojas').hidden) fechar($('#lojas'));
  });
  $('#lojaBtn').onclick = () => { renderLojas(); lojasMsg(''); abrir($('#lojas')); };
  $('#lojasFechar').onclick = () => history.back();
  $('#lTrocarUsuario').onclick = () => { history.back(); setTimeout(() => window.abrirAcesso && window.abrirAcesso(), 150); };
  $('#histFechar').onclick = () => history.back();
  $('#lUsuario').addEventListener('input', e => { cfg.usuario = e.target.value.trim(); gravar(); });

  $('#lojasLista').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sel !== undefined) { await trocar(b.dataset.sel); renderLojas(); if (b.dataset.sel !== 'local') history.back(); }
    else if (b.dataset.hist) abrirHist(b.dataset.hist);
    else if (b.dataset.sync) { if (cfg.atual !== b.dataset.sync) await trocar(b.dataset.sync); else await sync(true); renderLojas(); }
    else if (b.dataset.sair) {
      const t = cfg.tabelas.find(x => x.tid === b.dataset.sair);
      if (!t || !confirm(`Sair da tabela "${t.nome}"? Os produtos dela saem deste aparelho (na nuvem continuam).`)) return;
      if (cfg.atual === t.tid) await trocar('local');
      await limparLocal(t.tid);
      cfg.tabelas = cfg.tabelas.filter(x => x.tid !== t.tid); gravar(); renderLojas(); pintar();
    }
  });

  async function entrar(criar) {
    const nome = $('#lNome').value.trim().replace(/\s+/g, ' '), senha = $('#lSenha').value, quem = $('#lUsuario').value.trim();
    if (!quem) return lojasMsg('Digite o seu nome lá em cima.', true);
    if (!nome) return lojasMsg('Digite o nome da tabela.', true);
    if (senha.length < 6) return lojasMsg('A senha precisa ter pelo menos 6 caracteres.', true);
    const b = backend(); if (!b) return lojasMsg('Falta configurar a conexão com a nuvem (⚙️ abaixo).', true);
    lojasMsg('Verificando…');
    try {
      const tid = await Nuvem.hashTabela(nome, senha);
      let meta = await b.obterMeta(tid);
      if (criar) {
        if (meta) return lojasMsg('Já existe uma tabela com esse nome e senha. Use "Entrar".', true);
        await b.criarMeta(tid, { nome, por: quem }); meta = { nome };
      } else if (!meta) return lojasMsg('Não encontrei: confira o nome e a senha. (Primeira vez? use "Criar tabela nova".)', true);
      cfg.usuario = quem;
      if (!cfg.tabelas.find(t => t.tid === tid)) cfg.tabelas.push({ tid, nome: meta.nome || nome, cursor: null, rotuloPendente: '', meta });
      if (criar && $('#lCopiar').checked) {
        const locais = await todosDe('local');
        const w = db.transaction('itens', 'readwrite'), s = w.objectStore('itens');
        locais.forEach(({ id, _base, ...r }) => s.add({ ...r, tid }));
        await new Promise((res, rej) => { w.oncomplete = res; w.onerror = () => rej(w.error); });
      }
      gravar(); $('#lSenha').value = ''; $('#lNome').value = ''; lojasMsg('');
      await trocar(tid); history.back();
      toast(criar ? 'Tabela criada' : 'Entrou na tabela');
    } catch (e) {
      if (!e.offline && !e.existe) { problemaNuvem = true; renderLojas(); }
      lojasMsg(e.offline ? 'Sem internet.' : e.existe ? e.message : 'Erro: ' + (e.message || e), true);
    }
  }
  $('#lEntrar').onclick = () => entrar(false);
  $('#lCriar').onclick = () => entrar(true);

  /* ---------- conexão ---------- */
  $('#fbSalvar').onclick = () => {
    const t = $('#fbTexto').value, k = /apiKey["']?\s*[:=]\s*["']([^"']+)/.exec(t), p = /projectId["']?\s*[:=]\s*["']([^"']+)/.exec(t);
    if (!k || !p) { $('#fbMsg').textContent = 'Não achei apiKey e projectId no texto colado.'; $('#fbMsg').className = 'hint erro'; return; }
    cfg.fb = { apiKey: k[1], projectId: p[1] }; gravar(); $('#fbTexto').value = '';
    renderLojas(); toast('Conexão salva');
  };
  const DICA = { 403: 'As regras do Firestore estão bloqueando: cole as regras do arquivo NUVEM-LEIA-ME.txt e publique.', 400: 'Chave (apiKey) ou projeto inválido.', 404: 'O banco Firestore não foi criado nesse projeto (ou o projectId está errado).' };
  $('#fbTestar').onclick = async () => {
    const b = backend(), box = $('#fbPassos');
    if (!b) { box.innerHTML = '<p class="passo ruim">Salve a conexão primeiro.</p>'; return; }
    box.innerHTML = '<p class="hint">Testando…</p>';
    try {
      const ps = await b.testar();
      box.innerHTML = ps.map(p => `<div class="passo ${p.ok ? 'ok' : 'ruim'}">${p.ok ? '✅' : '❌'} ${esc(p.nome)}${p.ok ? '' : ': ' + esc(p.erro)}</div>`).join('') +
        (ps.every(p => p.ok) ? '<p class="passo ok"><b>Tudo certo. Pode criar as tabelas.</b></p>' : '');
    } catch (e) { box.innerHTML = `<div class="passo ruim">❌ ${esc(e.message)}</div>`; }
  };

  /* ---------- histórico ---------- */
  async function abrirHist(tid) {
    const t = cfg.tabelas.find(x => x.tid === tid), b = backend(); if (!t || !b) return;
    $('#histNome').textContent = t.nome; $('#histLista').innerHTML = '<p class="hint">Carregando…</p>';
    abrir($('#hist'));
    try {
      const h = await b.listarHistorico(tid, 40);
      $('#histLista').innerHTML = h.length ? h.map(x => {
        const ms = x.mudancas.slice(0, 300).map(m => `<div class="mud"><b>${esc(m.nce)}</b> ${esc(String(m.nome || '').slice(0, 40))}<br>${esc(Nuvem.ROTULO[m.campo] || m.campo)}: <small>${esc(m.de || '—')}</small> → <b>${esc(m.para || '—')}</b></div>`).join('');
        return `<details class="card"><summary><b>${esc(x.rotulo || 'Edição')}</b><br><small>${esc(x.quem)} · ${esc(dataBR(x.t))} · ${x.n} alterações</small></summary>${ms}${x.mudancas.length > 300 ? '<p class="hint">… e mais ' + (x.mudancas.length - 300) + '</p>' : ''}${x.mudancas.length ? '' : '<p class="hint">Atualização sem alterações de valores.</p>'}</details>`;
      }).join('') : '<div class="empty">Nenhuma atualização ainda.</div>';
    } catch (e) { $('#histLista').innerHTML = `<div class="empty">Não consegui carregar: ${esc(e.message)}</div>`; }
  }

  /* ---------- administrador (entra pela tela de login com nome + código + senha de administrador) ---------- */
  const admMsg = (m, erro) => { const e = $('#admMsg'); if (e) { e.textContent = m || ''; e.className = 'hint' + (erro ? ' erro' : ''); } };
  const ctx = () => { const t = tabAtual(), b = backend(); if (!t || !b) { admMsg('Entre numa tabela de loja primeiro.', true); return null; } return { t, b }; };
  async function apagarTudo(pedir) {
    const c = ctx(); if (!c) return; const { t, b } = c;
    if (pedir && !confirm(`Apagar a tabela "${t.nome}" de TODOS os aparelhos e da nuvem?\n\nOs vendedores ficam com a tabela vazia (cada aparelho apaga ao abrir com internet). Você importa a tabela nova depois.`)) return;
    admMsg('Apagando…');
    let aviso = '';
    try { const n = await b.apagarItens(t.tid); aviso = `${n} produtos apagados da nuvem. `; }
    catch (e) { aviso = e.status === 403 ? 'A nuvem não deixou apagar os produtos (falta a regra "delete" em itens, veja NUVEM-LEIA-ME.txt). ' : 'Não consegui apagar os produtos da nuvem: ' + e.message + '. '; }
    try {
      const reset = Date.now().toString(36); await b.definirControle(t.tid, { reset });
      await limparLocal(t.tid); t.cursor = null; t.reset = reset; delete t.visto; t.pendente = false; gravar();
      try { localStorage.removeItem('nce-log-' + t.tid); } catch { /* ignora */ }
      await buscar(); renderTabela(); pintarAviso();
      admMsg(aviso + 'Todos os aparelhos vão apagar a tabela local ao abrir com internet.');
    } catch (e) { admMsg('Falhou: ' + (e.offline ? 'sem internet.' : e.message), true); }
  }
  $('#admApagar').onclick = () => apagarTudo(true);
  $('#admBloquear').onclick = async () => {
    const c = ctx(); if (!c) return; const { t, b } = c;
    if (!confirm(`Bloquear a loja "${t.nome}"? Todos os vendedores perdem o acesso e a tabela some dos aparelhos (você continua com acesso).`)) return;
    try { await b.definirControle(t.tid, { ativa: 'nao', aviso: $('#admAviso').value.trim() }); t.bloqueada = true; gravar(); renderAdmin(); pintarAviso(); admMsg('Loja bloqueada. Cada aparelho é bloqueado ao abrir com internet.'); }
    catch (e) { admMsg('Falhou: ' + (e.offline ? 'sem internet.' : e.message), true); }
  };
  $('#admLiberar').onclick = async () => {
    const c = ctx(); if (!c) return; const { t, b } = c;
    try { await b.definirControle(t.tid, { ativa: 'sim', aviso: '' }); t.bloqueada = false; gravar(); renderAdmin(); pintarAviso(); admMsg('Loja liberada.'); }
    catch (e) { admMsg('Falhou: ' + (e.offline ? 'sem internet.' : e.message), true); }
  };
  $('#admSair').onclick = () => { delete cfg.admin; delete cfg.visao; gravar(); pintarPapel(); document.querySelector('nav button[data-tab="busca"]').click(); pintarAviso(); toast('Saiu do modo administrador'); };
  $('#admHist').onclick = () => { const t = tabAtual(); if (t) abrirHist(t.tid); };
  $('#admUsuarios').addEventListener('click', async e => {
    const bt = e.target.closest('[data-bloq]'); if (!bt) return; const c = ctx(); if (!c) return;
    const bloquear = bt.dataset.acao === 'sim';
    if (bloquear && !confirm('Bloquear este vendedor? Ele perde o acesso e a tabela some do aparelho dele.')) return;
    try { await c.b.definirUsuario(c.t.tid, bt.dataset.bloq, { bloqueado: bloquear }); renderAdmin(); } catch (er) { admMsg('Falhou: ' + (er.message || er), true); }
  });
  $('#admUsuarios').addEventListener('change', async e => {
    const sl = e.target.closest('[data-cargo]'); if (!sl) return; const c = ctx(); if (!c) return;
    try { await c.b.definirUsuario(c.t.tid, sl.dataset.cargo, { cargo: sl.value }); toast('Cargo atualizado: ' + (CARGOS[sl.value] || sl.value)); } catch (er) { admMsg('Falhou: ' + (er.message || er), true); }
  });
  $('#admDia').addEventListener('change', () => renderAdmin(true));
  window.renderAdmin = async soMov => {
    const t = tabAtual(), b = backend(); if (!cfg.admin || !$('#admCorpo')) return;
    $('#admInfo').textContent = !t ? 'Entre numa tabela de loja para administrar.' : `Loja ${t.nome} · ${t.bloqueada ? '🔒 bloqueada para os vendedores' : '🔓 liberada'}`;
    if (!t || !b) return;
    if (!$('#admDia').options.length) {
      const hoje = new Date(); let o = '';
      for (let k = 0; k < 7; k++) { const d = new Date(hoje); d.setDate(hoje.getDate() - k); o += `<option value="${k}">${k === 0 ? 'Hoje' : k === 1 ? 'Ontem' : d.toLocaleDateString('pt-BR', { weekday: 'long' })} · ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</option>`; }
      $('#admDia').innerHTML = o;
    }
    if (!soMov) {
      $('#admUsuarios').innerHTML = '<b>👥 Quem acessa</b><p class="hint">Carregando…</p>';
      try {
        const us = await b.listarUsuarios(t.tid), eu = cfg.vendedor && cfg.vendedor.cod; let vs = []; try { vs = await b.listarVendas(t.tid); } catch { /* sem a regra "vendas" */ }
        const tot = c => { const m = vs.filter(v => String(v.cod) === String(c) && v.teste !== 'sim'); return { n: m.length, v: m.reduce((a, v) => a + (parseInt(v.total, 10) || 0), 0) }; };
        $('#admUsuarios').innerHTML = '<b>👥 Quem acessa</b> <small class="muted">' + us.length + ' vendedores</small>' + (us.length ? us.map(u => `<div class="usu${u.bloqueado ? ' bloq' : ''}"><div><b>${esc(u.nome || '—')}</b> <small>cód. ${esc(u.cod)}</small><br><small>último acesso: ${esc(dataHora(u.ultimo) || '—')}${u.bloqueado ? ' · 🔒 bloqueado' : ''}</small><br><small>🛒 ${tot(u.cod).n} vendas · ${Sim.brl(tot(u.cod).v)}</small><br><select class="cargoSel" data-cargo="${esc(u.cod)}"><option value="vendedor"${u.cargo !== 'supervisor' ? ' selected' : ''}>Vendedor</option><option value="supervisor"${u.cargo === 'supervisor' ? ' selected' : ''}>Supervisor Vendas Externas</option></select></div>${String(u.cod) === String(eu) ? '' : `<button class="mini" data-bloq="${esc(u.cod)}" data-acao="${u.bloqueado ? 'nao' : 'sim'}">${u.bloqueado ? 'Liberar' : 'Bloquear'}</button>`}</div>`).join('') : '<p class="hint">Ninguém registrado ainda. Cada vendedor aparece aqui depois de entrar com a versão nova do app.</p>');
      } catch (e) { $('#admUsuarios').innerHTML = `<b>👥 Quem acessa</b><p class="hint erro">${e.status === 403 ? 'A nuvem bloqueou: acrescente a regra "usuarios" em NUVEM-LEIA-ME.txt.' : esc(e.message || e)}</p>`; }
    }
    $('#admEntSai').querySelector('.res').innerHTML = '<p class="hint">Carregando…</p>';
    try {
      const h = await b.listarHistorico(t.tid, 300), alvo = new Date(); alvo.setDate(alvo.getDate() - (parseInt($('#admDia').value, 10) || 0));
      const doDia = h.filter(x => mesmoDia(new Date(x.t), alvo));
      const entradas = doDia.filter(x => x.rotulo), mv = [], saiu = [];
      doDia.forEach(x => x.mudancas.forEach(m => {
        if (!x.rotulo && (m.campo === 'defeito' || m.campo === 'vend')) { const dl = (parseInt(m.para, 10) || 0) - (parseInt(m.de, 10) || 0); if (dl) mv.push({ t: x.t, quem: x.quem, nce: m.nce, nome: m.nome, campo: m.campo, dl }); }
        if (x.rotulo && m.campo === 'qtd' && m.para === '0' && m.de && m.de !== '0') saiu.push(m);
      }));
      mv.sort((p, q) => (p.t < q.t ? 1 : -1));
      const soma = c => mv.filter(m => m.campo === c && m.dl > 0).reduce((s, m) => s + m.dl, 0);
      $('#admEntSai').querySelector('.res').innerHTML =
        `<div class="tags"><span class="tag2">📥 ${entradas.length} ${entradas.length === 1 ? 'atualização' : 'atualizações'} de tabela</span> <span class="tag2">🛒 ${soma('vend')} vendidos</span> <span class="tag2">💥 ${soma('defeito')} quebrados</span> <span class="tag2">📤 ${saiu.length} saíram da tabela</span></div>` +
        (entradas.length ? '<b>📥 O que entrou</b>' + entradas.map(x => `<div class="mud"><small>${esc(hora(x.t))} · ${esc(x.quem)}</small><br>${esc(x.rotulo)} · <b>${x.n} alterações</b></div>`).join('') : '') +
        (mv.length ? '<b>🛒 Vendidos e 💥 quebrados</b>' + mv.slice(0, 200).map(m => `<div class="mud"><small>${esc(hora(m.t))} · ${esc(m.quem)}</small><br><b>${esc(m.nce)}</b> ${esc(String(m.nome || '').slice(0, 44))}<br>${m.campo === 'vend' ? '🛒 Vendido' : '💥 Quebrado'}: <b>${m.dl > 0 ? '+' + m.dl : m.dl}</b></div>`).join('') : '') +
        (saiu.length ? '<b>📤 Saíram da tabela (saldo foi a 0)</b>' + saiu.slice(0, 200).map(m => `<div class="mud"><b>${esc(m.nce)}</b> ${esc(String(m.nome || '').slice(0, 44))}<br><small>saldo ${esc(m.de)} → 0</small></div>`).join('') : '') +
        (!entradas.length && !mv.length && !saiu.length ? '<p class="hint">Nada registrado nesse dia.</p>' : '');
    } catch (e) { $('#admEntSai').querySelector('.res').innerHTML = `<p class="hint erro">${e.offline ? 'Sem internet.' : esc(e.message || e)}</p>`; }
  };

  /* ---------- início ---------- */
  window.iniciarLojas = () => {
    if (!tabAtual()) cfg.atual = 'local';
    tidAtual = cfg.atual; pintar(); prepararRotulo();
    if (cfg.atual !== 'local') { setTimeout(() => sync(), 300); verificarValidade(); }
    setInterval(() => { if (!document.hidden && cfg.atual !== 'local' && !ocupado) { sync(); verificarValidade(); } }, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && cfg.atual !== 'local') sync(); });
    window.addEventListener('online', () => { if (cfg.atual !== 'local') sync(); });
  };
  // Entrada do vendedor: nome + código + sigla da loja + senha. A tabela da loja é criada na primeira entrada.
  async function acessar(sigla, senha, nome, cod) {
    const b = backend(); if (!b) throw new Error('Sem conexão com a nuvem configurada.');
    const nomeTab = sigla, tid = await Nuvem.hashTabela(nomeTab, senha), quem = `${nome} (${cod})`;
    let meta = await b.obterMeta(tid);
    if (meta && meta.ativa === 'nao') throw new Error(meta.aviso || 'O acesso a esta loja foi encerrado pelo administrador.');
    let cargo = 'vendedor';
    try { const u = await b.obterUsuario(tid, cod); if (u && u.bloqueado) throw new Error('Seu acesso foi bloqueado pelo administrador.'); if (u && u.cargo) cargo = u.cargo; } catch (e) { if (/bloqueado/.test(e.message)) throw e; /* sem a regra "usuarios" na nuvem: segue */ }
    delete cfg.admin; delete cfg.visao; cfg.cargo = cargo;
    if (!meta) { await b.criarMeta(tid, { nome: nomeTab, por: quem }); meta = { nome: nomeTab, reset: '' }; }
    cfg.usuario = quem; cfg.vendedor = { nome, cod, sigla };
    if (!cfg.tabelas.find(t => t.tid === tid)) cfg.tabelas.push({ tid, nome: meta.nome || nomeTab, cursor: null, rotuloPendente: '', reset: meta.reset || '', meta });
    gravar(); await trocar(tid);
    registrar(tabAtual(), b);
  }
  // administrador: o código da tabela vem do pacote criptografado em acesso.js (não precisa da senha da loja)
  async function acessarAdmin(sigla, tid, nome, cod) {
    const b = backend(); if (!b) throw new Error('Sem conexão com a nuvem configurada.');
    const quem = `${nome} (${cod})`;
    let meta = await b.obterMeta(tid);
    if (!meta) { await b.criarMeta(tid, { nome: sigla, por: quem }); meta = { nome: sigla, reset: '' }; }
    cfg.usuario = quem; cfg.vendedor = { nome, cod, sigla }; cfg.admin = true; cfg.visao = 'adm'; cfg.cargo = 'vendedor';
    if (!cfg.tabelas.find(t => t.tid === tid)) cfg.tabelas.push({ tid, nome: meta.nome || sigla, cursor: null, rotuloPendente: '', reset: meta.reset || '', meta });
    gravar(); await trocar(tid);
    registrar(tabAtual(), b);
  }
  async function registrar(t, b) {
    if (!t || !cfg.vendedor) return;
    try { await b.registrarUsuario(t.tid, { cod: cfg.vendedor.cod, nome: cfg.vendedor.nome }); t.regEm = Date.now(); gravar(); } catch { /* sem a regra "usuarios": ignora */ }
  }
  function sair() { delete cfg.vendedor; delete cfg.admin; delete cfg.visao; delete cfg.cargo; cfg.usuario = ''; gravar(); pintarPapel(); }
  // botão da patente: o administrador alterna entre as visões para testar; os demais abrem "Meu espaço"
  function aoTocarTag() {
    if (!cfg.admin) { document.querySelector('nav button[data-tab="meu"]').click(); return; }
    const o = ['adm', 'supervisor', 'vendedor']; cfg.visao = o[(o.indexOf(papel()) + 1) % 3]; gravar(); pintarPapel();
    toast('Testando como: ' + CARGOS[cfg.visao]);
    const ativa = document.querySelector('nav button.on'); if (ativa && getComputedStyle(ativa).display === 'none') document.querySelector('nav button[data-tab="busca"]').click();
  }
  document.addEventListener('click', e => { if (e.target.id === 'tagBtn') aoTocarTag(); });
  window._lojas = { apagarTudo, be: () => backend(), tab: () => tabAtual(), gravar: () => gravar(), papel, CARGOS, pintarPapel, sync, cfg: () => cfg, trocar, acessar, acessarAdmin, sair, vendedor: () => cfg.vendedor || null, nomeLoja: () => { const t = tabAtual(); return t ? t.nome : ''; } };
})();
