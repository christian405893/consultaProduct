/* Vendas, "Meu espaço" (vendedor) e painel do Supervisor de Vendas Externas.
   Cada venda aceita fica em tabelas/{tid}/vendas, com o horário da simulação e o do aceite do cliente.
   Atenção: a separação por cargo vale dentro do app (as regras da nuvem são abertas). */
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const L = () => window._lojas;
  const brl = c => Sim.brl(parseInt(c, 10) || 0);
  const diaStr = d => { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const hm = iso => { const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  const dm = dia => { const [a, m, d] = String(dia).split('-'); return d + '/' + m + '/' + a; };
  const codDe = quem => { const m = /\(([^()]*)\)\s*$/.exec(String(quem || '')); return m ? m[1] : ''; };
  const papel = () => L().papel();
  const emTeste = () => !!(L().cfg().admin && papel() !== 'adm');
  // vendas de teste só aparecem para o administrador
  const visiveis = vs => vs.filter(v => v.teste !== 'sim' || L().cfg().admin);

  /* ---------- registrar venda (cliente aceitou o plano) ---------- */
  async function registrar(d) {
    const l = L(), t = l.tab(), v = l.cfg().vendedor; if (!t || !v || l.cfg().atual === 'local') throw new Error('Entre numa tabela de loja para registrar a venda.');
    const agora = new Date();
    const venda = { id: agora.getTime().toString(36) + Math.random().toString(36).slice(2, 7), cod: String(v.cod), nome: v.nome, nce: String(d.nce || ''), produto: String(d.produto || ''), preco: String(d.preco || 0), tipo: d.tipo, n: String(d.n), parcela: String(d.parcela || 0), total: String(d.total || 0), garantia: String(d.garantia || 0), seg: d.seg || '', entrada: String(d.entrada || 0), simEm: d.simEm || agora.toISOString(), aceitoEm: agora.toISOString(), dia: diaStr(agora), teste: emTeste() ? 'sim' : 'nao' };
    (t.pendVendas ||= []).push(venda); l.gravar();
    try { await flush(); } catch { /* fica na fila */ }
    return venda;
  }
  let enviando = false;
  async function flush() {
    const l = L(), t = l.tab(), b = l.be(); if (!t || !b || !t.pendVendas || !t.pendVendas.length || enviando) return;
    enviando = true;
    try {
      while (t.pendVendas.length) { await b.gravarVenda(t.tid, t.pendVendas[0]); t.pendVendas.shift(); l.gravar(); }
    } finally { enviando = false; }
  }

  /* ---------- peças de tela ---------- */
  const forma = v => (v.tipo === 'crediario' ? 'Crediário' : 'Cartão') + ` ${v.n}x de ${brl(v.parcela)}`;
  const segNome = v => (v.seg === 'g1' ? 'GE1' : v.seg === 'g2' ? 'GE2' : 'Sem GE');
  const cartaoVenda = (v, comNome) => `<div class="mud"><small>✅ aceito às <b>${hm(v.aceitoEm)}</b> · simulado às ${hm(v.simEm)}${v.teste === 'sim' ? ' · (teste)' : ''}${comNome ? ' · ' + esc(v.nome) : ''}</small><br><b>${esc(v.nce)}</b> ${esc(String(v.produto || '').slice(0, 44))}<br>${esc(forma(v))} · total <b>${brl(v.total)}</b><br><small>${esc(segNome(v))}${parseInt(v.garantia, 10) ? ' ' + brl(v.garantia) : ''}${parseInt(v.entrada, 10) ? ' · entrada ' + brl(v.entrada) : ''}</small></div>`;
  const soma = vs => ({ n: vs.length, total: vs.reduce((s, v) => s + (parseInt(v.total, 10) || 0), 0), gar: vs.reduce((s, v) => s + (parseInt(v.garantia, 10) || 0), 0) });
  const resumo = s => `<div class="tags"><span class="tag2">🛒 ${s.n} ${s.n === 1 ? 'venda' : 'vendas'}</span> <span class="tag2">💰 ${brl(s.total)}</span> <span class="tag2">🛡 garantia ${brl(s.gar)}</span></div>`;
  function movs(h, cods, dia) {
    const mv = [];
    h.filter(x => !x.rotulo && cods.includes(codDe(x.quem)) && (!dia || diaStr(new Date(x.t)) === dia)).forEach(x => (x.mudancas || []).filter(m => m.campo === 'defeito' || m.campo === 'vend').forEach(m => {
      const dl = (parseInt(m.para, 10) || 0) - (parseInt(m.de, 10) || 0); if (dl) mv.push({ t: x.t, quem: x.quem, nce: m.nce, nome: m.nome, campo: m.campo, dl });
    }));
    return mv.sort((p, q) => (p.t < q.t ? 1 : -1));
  }
  const htmlMov = (mv, comNome) => mv.length ? mv.slice(0, 200).map(m => `<div class="mud"><small>${esc(new Date(m.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}${comNome ? ' · ' + esc(m.quem) : ''}</small><br><b>${esc(m.nce)}</b> ${esc(String(m.nome || '').slice(0, 44))}<br>${m.campo === 'vend' ? '🛒 Vendido' : '💥 Quebrado'}: <b>${m.dl > 0 ? '+' + m.dl : m.dl}</b></div>`).join('') : '<p class="hint">Nada marcado.</p>';
  const erroNuvem = e => `<p class="hint erro">${e && e.status === 403 ? 'A nuvem bloqueou: publique as regras novas ("vendas" e "grupos") de NUVEM-LEIA-ME.txt.' : e && e.offline ? 'Sem internet.' : esc((e && e.message) || e)}</p>`;
  const diasOpc = (sel, k0) => '<option value="">Todos os dias</option>' + [0, 1, 2, 3, 4, 5, 6].map(k => { const x = new Date(); x.setDate(x.getDate() - k); const v = diaStr(x); return `<option value="${v}"${v === sel ? ' selected' : ''}>${k === 0 ? 'Hoje' : k === 1 ? 'Ontem' : x.toLocaleDateString('pt-BR', { weekday: 'long' })} · ${dm(v)}</option>`; }).join('');

  /* ---------- Meu espaço ---------- */
  let meuDia = diaStr();
  async function renderMeu() {
    const l = L(), c = l.cfg(), v = c.vendedor, el = $('#meuCorpo'); if (!el) return;
    const t = l.tab(), b = l.be();
    if (!v || !t || c.atual === 'local') { el.innerHTML = '<p class="hint">Entre numa tabela de loja para ver o seu espaço.</p>'; return; }
    const p = papel();
    el.innerHTML = `<div class="card perfil"><div class="pf-nome">${esc(v.nome)}</div><div>Código: <b>${esc(v.cod)}</b></div><div>Patente: <b>${esc(l.CARGOS[p])}</b>${c.admin && p !== 'adm' ? ' <small>(modo de teste)</small>' : ''}</div><div>Tabela: <b>${esc(l.tab().nome)}</b></div></div>
      <div class="card" id="meuVendas"><b>🛒 Meu histórico de vendas</b><p class="hint">Só você vê esta lista. Carregando…</p></div>
      <div class="card" id="meuLog"><b>📝 Meu log de quebrados e vendidos</b> <select id="meuDia">${diasOpc(meuDia)}</select><div class="res"><p class="hint">Carregando…</p></div></div>`;
    if (!b) return;
    try {
      const vs = visiveis(await b.listarVendas(t.tid, { cod: v.cod })), dias = [...new Set(vs.map(x => x.dia))].sort().reverse(), s = soma(vs.filter(x => x.teste !== 'sim'));
      $('#meuVendas').innerHTML = '<b>🛒 Meu histórico de vendas</b> <small class="muted">só você vê</small>' + resumo(s) +
        (dias.length ? dias.map(d => { const dv = vs.filter(x => x.dia === d), sd = soma(dv); return `<details class="logu"${d === diaStr() ? ' open' : ''}><summary>${dm(d)} · <b>${sd.n} ${sd.n === 1 ? 'venda' : 'vendas'}</b> · ${brl(sd.total)}</summary>${dv.map(x => cartaoVenda(x)).join('')}</details>`; }).join('') : '<p class="hint">Nenhuma venda registrada ainda. Depois de "Gerar plano", toque em "Cliente aceitou" para registrar.</p>');
    } catch (e) { $('#meuVendas').innerHTML = '<b>🛒 Meu histórico de vendas</b>' + erroNuvem(e); }
    try {
      const h = await b.listarHistorico(t.tid, 400);
      $('#meuLog .res').innerHTML = htmlMov(movs(h, [String(v.cod)], meuDia));
    } catch (e) { $('#meuLog .res').innerHTML = erroNuvem(e); }
  }
  document.addEventListener('change', e => { if (e.target.id === 'meuDia') { meuDia = e.target.value; renderMeu(); } });

  /* ---------- Painel do supervisor ---------- */
  const sup = { dia: diaStr(), todos: false, membros: null, usuarios: [] };
  async function renderSup() {
    const l = L(), c = l.cfg(), v = c.vendedor, el = $('#supCorpo'); if (!el) return;
    const t = l.tab(), b = l.be();
    if (!v || !t || !b || c.atual === 'local') { el.innerHTML = '<p class="hint">Entre numa tabela de loja para abrir o painel.</p>'; return; }
    el.innerHTML = '<p class="hint">Carregando…</p>';
    try {
      const [us, gs, vs0, h] = await Promise.all([b.listarUsuarios(t.tid), b.listarGrupos(t.tid), b.listarVendas(t.tid), b.listarHistorico(t.tid, 500)]);
      const vendedores = us.filter(u => String(u.cod) !== String(v.cod) && (u.cargo || 'vendedor') === 'vendedor' || (c.admin && String(u.cod) === String(v.cod)));
      sup.usuarios = vendedores;
      const gid = sup.dia + '_' + v.cod, g = gs.find(x => x.id === gid);
      if (sup.membros === null) sup.membros = g ? g.membros.map(String) : [];
      const vs = visiveis(vs0), alvo = sup.membros;
      const doGrupo = vs.filter(x => alvo.includes(String(x.cod)) && (sup.todos || x.dia === sup.dia));
      const sg = soma(doGrupo.filter(x => x.teste !== 'sim' || c.admin));
      el.innerHTML = `<div class="card"><b>📅 Dia da ação de vendas</b><input type="date" id="supDia" value="${esc(sup.dia)}">
        <b>👥 Vendedores do grupo</b> <small class="muted">${g ? 'grupo salvo para este dia' : 'ainda sem grupo neste dia'}</small>
        ${vendedores.length ? vendedores.map(u => `<label class="chk"><input type="checkbox" data-m="${esc(u.cod)}"${alvo.includes(String(u.cod)) ? ' checked' : ''}> ${esc(u.nome || '—')} <small>cód. ${esc(u.cod)}</small></label>`).join('') : '<p class="hint">Nenhum vendedor cadastrado nesta tabela ainda.</p>'}
        <button id="supSalvar" class="btn primary">Salvar grupo do dia</button> <label class="chk"><input type="checkbox" id="supTodos"${sup.todos ? ' checked' : ''}> somar todos os dias</label></div>
        <div class="card"><b>📊 Total do grupo ${sup.todos ? '(todos os dias)' : '(' + dm(sup.dia) + ')'}</b>${resumo(sg)}</div>
        ${alvo.map(cod => { const u = vendedores.find(x => String(x.cod) === cod) || { nome: cod, cod }; const dv = doGrupo.filter(x => String(x.cod) === cod), s = soma(dv); return `<div class="card"><details><summary><b>${esc(u.nome)}</b> <small>cód. ${esc(cod)}</small> · ${s.n} ${s.n === 1 ? 'venda' : 'vendas'} · ${brl(s.total)} · 🛡 ${brl(s.gar)}</summary>${dv.length ? dv.map(x => cartaoVenda(x)).join('') : '<p class="hint">Sem vendas.</p>'}<b>📝 Quebrados e vendidos marcados</b>${htmlMov(movs(h, [cod], sup.todos ? '' : sup.dia))}</details></div>`; }).join('')}
        ${alvo.length ? `<div class="card"><b>📝 Log do grupo (quebrados e vendidos)</b>${htmlMov(movs(h, alvo, sup.todos ? '' : sup.dia), true)}</div>` : '<p class="hint">Marque os vendedores do dia e toque em "Salvar grupo do dia".</p>'}`;
    } catch (e) { el.innerHTML = erroNuvem(e); }
  }
  document.addEventListener('change', e => {
    if (e.target.id === 'supDia') { sup.dia = e.target.value || diaStr(); sup.membros = null; renderSup(); }
    else if (e.target.id === 'supTodos') { sup.todos = e.target.checked; sup.membros = [...document.querySelectorAll('#supCorpo [data-m]:checked')].map(x => x.dataset.m); renderSup(); }
  });
  document.addEventListener('click', async e => {
    if (e.target.id !== 'supSalvar') return;
    const l = L(), t = l.tab(), b = l.be(), v = l.cfg().vendedor; if (!t || !b) return;
    const membros = [...document.querySelectorAll('#supCorpo [data-m]:checked')].map(x => x.dataset.m);
    try { await b.salvarGrupo(t.tid, { id: sup.dia + '_' + v.cod, sup: String(v.cod), supNome: v.nome, dia: sup.dia, membros }); sup.membros = membros; window.toast && window.toast('Grupo salvo'); renderSup(); }
    catch (er) { window.toast && window.toast('Falhou: ' + (er.message || er)); }
  });

  function aoMudarPapel() {
    const ativa = document.querySelector('nav button.on');
    if (ativa && getComputedStyle(ativa).display === 'none') document.querySelector('nav button[data-tab="busca"]').click();
    else if (ativa && ativa.dataset.tab === 'meu') renderMeu(); else if (ativa && ativa.dataset.tab === 'sup') renderSup();
  }
  window.Vendas = { registrar, flush, renderMeu, renderSup, aoMudarPapel, emTeste };
})();
