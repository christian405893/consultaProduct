/* Carrinho: simular 2 ou mais produtos num mesmo plano. */
(function () {
  const $ = s => document.querySelector(s);
  const KEY = 'ct-carrinho';
  let itens = [], forma = 'crediario', entrada = '', parcela = 0, planoSim = '';
  try { itens = JSON.parse(localStorage.getItem(KEY) || '[]') || []; } catch { itens = []; }
  const salvar = () => { try { localStorage.setItem(KEY, JSON.stringify(itens)); } catch { } };
  const c = v => Sim.cents(v);
  const gv = it => (it.gar === 'g1' || it.gar === 'g2') ? (it[it.gar] || 0) : 0;
  const lin = it => ({ preco: it.preco * it.qtd, gar: gv(it) * it.qtd });
  const tot = () => itens.reduce((s, it) => { const l = lin(it); s.preco += l.preco; s.gar += l.gar; return s; }, { preco: 0, gar: 0 });
  const nUn = () => itens.reduce((s, i) => s + i.qtd, 0);

  function barra() {
    const b = $('#cartBar'); if (!b) return;
    const t = tot();
    b.hidden = !itens.length || !$('#carrinho').hidden;
    b.innerHTML = `🛒 Ver carrinho <b>(${nUn()})</b> <span>${Sim.brl(t.preco + t.gar)}</span>`;
  }

  window.addCarrinho = function () {
    if (typeof atual === 'undefined' || !atual) return;
    const preco = c(atual.preco);
    if (!preco) return toast('Informe o preço à vista do produto.');
    const g1 = c(atual.g1), g2 = c(atual.g2);
    let gar = (typeof sim !== 'undefined' && sim.gar) || 'nenhuma';
    if ((gar === 'g1' && !g1) || (gar === 'g2' && !g2)) gar = 'nenhuma';
    const ex = itens.find(i => i.nce === atual.nce);
    if (ex) { ex.qtd++; }
    else itens.push({ nce: atual.nce, nome: atual.nome || '', preco, g1, g2, gar, qtd: 1 });
    salvar(); barra();
    toast(ex ? 'Mais uma unidade no carrinho' : 'Adicionado ao carrinho (' + nUn() + ')');
    history.back(); // volta para a busca, para escolher o próximo produto
  };

  async function atualizarPrecos() {
    try {
      const todosItens = await todos(), por = {}; todosItens.forEach(i => { por[i.nce] = i; });
      itens.forEach(it => { const r = por[it.nce]; if (!r) return; if (c(r.preco)) it.preco = c(r.preco); it.g1 = c(r.g1); it.g2 = c(r.g2); it.nome = r.nome || it.nome; if (it.gar === 'g1' && !it.g1 || it.gar === 'g2' && !it.g2) it.gar = 'nenhuma'; });
      salvar();
    } catch { }
  }

  function textoPlano(r, l, ent) {
    const L = [`PLANO — ${nUn()} ${nUn() === 1 ? 'produto' : 'produtos'}`, ''];
    itens.forEach((it, k) => {
      const g = gv(it);
      L.push(`${k + 1}) ${it.nce} ${it.nome}${it.qtd > 1 ? ' (' + it.qtd + 'x)' : ''}`, `   À vista: ${Sim.brl(it.preco * it.qtd)}${g ? ' · ' + (it.gar === 'g1' ? 'GE1' : 'GE2') + ' ' + Sim.brl(g * it.qtd) : ' · Sem GE'}`);
    });
    const t = tot();
    L.push('', `Total à vista: ${Sim.brl(t.preco)}`);
    if (t.gar) L.push(`Garantia (GE): ${Sim.brl(t.gar)}`);
    if (ent) L.push(`Entrada: ${Sim.brl(ent)}`);
    L.push(`Forma: ${forma === 'crediario' ? 'Crediário' : 'Cartão de crédito'}`, `Parcelas: ${l.n}x de ${Sim.brl(l.parcela)}`, `Valor total: ${Sim.brl(l.total)}`);
    return L.join('\n');
  }

  function pintar() {
    const el = $('#cartCorpo'); if (!el) return;
    if (!itens.length) { el.innerHTML = '<div class="empty">O carrinho está vazio.<br>Abra um produto e toque em <b>Adicionar ao carrinho</b>.</div>'; barra(); return; }
    const t = tot(), cred = forma === 'crediario', ent = c(entrada);
    const r = (cred ? Sim.crediario : Sim.cartao)({ preco: t.preco, garantia: t.gar, entrada: ent });
    const lista = r.lista.filter(x => !x.semTaxa);
    if (!parcela || !lista.some(x => x.n === parcela)) parcela = lista.length ? lista[lista.length - 1].n : 0;
    const l = lista.find(x => x.n === parcela);
    const e20 = Math.round(t.preco * 0.2), e40 = Math.round(t.preco * 0.4);
    const opt = (it, k, rot) => { const v = k === 'nenhuma' ? 0 : it[k]; const off = k !== 'nenhuma' && !v; return `<button class="chip${it.gar === k ? ' on' : ''}" data-gar="${k}" data-nce="${esc(it.nce)}"${off ? ' disabled' : ''}>${rot}${v ? ' ' + Sim.brl(v) : ''}</button>`; };
    el.innerHTML = itens.map(it => `<div class="card cit"><div class="cit-top"><div><b>${esc(it.nce)}</b><div class="cit-nome">${esc(it.nome)}</div></div><button class="mini cit-x" data-rm="${esc(it.nce)}" aria-label="Tirar do carrinho">✕</button></div>
      <div class="cit-pr"><span>À vista <b>${Sim.brl(it.preco)}</b></span><span class="step"><button data-q="-1" data-nce="${esc(it.nce)}" aria-label="Menos">−</button><b>${it.qtd}</b><button data-q="1" data-nce="${esc(it.nce)}" aria-label="Mais">+</button></span></div>
      <div class="cit-ge">${opt(it, 'nenhuma', 'Sem GE')}${opt(it, 'g1', 'GE1')}${opt(it, 'g2', 'GE2')}</div></div>`).join('') +
      `<div class="card cit-tot"><div class="pl"><span>Produtos</span><b>${Sim.brl(t.preco)}</b></div>${t.gar ? `<div class="pl"><span>Garantia (GE)</span><b>${Sim.brl(t.gar)}</b></div>` : ''}</div>
      <div class="row seg"><button class="btn${cred ? ' on' : ''}" data-forma="crediario">Crediário</button><button class="btn${!cred ? ' on' : ''}" data-forma="cartao">Cartão de crédito</button></div>
      <label class="fld">Entrada (R$)<input id="cartEnt" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(entrada)}"></label>
      ${cred ? `<div class="entbtns"><button class="btn" data-ent="${e20}"><b>Entrada 20%</b><span>${Sim.brl(e20)}</span><small>Cliente da loja (comprou nos últimos 5 meses)</small></button><button class="btn" data-ent="${e40}"><b>Entrada 40%</b><span>${Sim.brl(e40)}</span><small>Não é cliente, ou comprou há mais de 6 meses</small></button></div>` : ''}
      ${r.financiado <= 0 ? '<div class="empty">A entrada cobre o valor total.</div>' : `<p class="hint">A parcelar: <b>${Sim.brl(r.financiado)}</b></p>
      <div id="cartPar" class="row seg col">${lista.map(x => `<button class="btn chip${x.n === parcela ? ' on' : ''}" data-n="${x.n}">${x.n}x</button>`).join('')}</div>
      <div class="card planoCard"><div class="pnome">${nUn()} ${nUn() === 1 ? 'produto' : 'produtos'}</div>${itens.map(it => `<div class="pl"><span>${esc(it.nce)}${it.qtd > 1 ? ' ×' + it.qtd : ''}</span><b>${Sim.brl(lin(it).preco + lin(it).gar)}</b></div>`).join('')}${ent ? `<div class="pl"><span>Entrada</span><b>${Sim.brl(ent)}</b></div>` : ''}<div class="pl"><span>${cred ? 'Crediário' : 'Cartão de crédito'}</span><b></b></div>
      <div class="pparc">${l.n}x de ${Sim.brl(l.parcela)}</div><div class="ptot">Valor total <b>${Sim.brl(l.total)}</b></div></div>
      <button id="cartCopiar" class="btn primary big">Copiar plano</button>
      <button id="cartAceitar" class="btn verde big">✅ Cliente aceitou — registrar venda</button>`}
      <button id="cartLimpar" class="btn">Esvaziar carrinho</button>`;
    el._l = l; el._r = r; el._ent = ent;
    barra();
  }

  function abrir() {
    atualizarPrecos().then(() => {
      planoSim = new Date().toISOString(); pintar();
      $('#carrinho').hidden = false; $('#carrinho').scrollTop = 0; barra();
      history.pushState({ carrinho: 1 }, '');
    });
  }
  function fechar() { $('#carrinho').hidden = true; barra(); }
  addEventListener('popstate', () => { if (!$('#carrinho').hidden) fechar(); });

  async function marcarVendido(it) {
    const r = (await todos()).find(i => i.nce === it.nce); if (!r) return;
    const q = numInt(r.qtd); let v = (r.vend || 0) + it.qtd;
    if (q !== null) v = Math.min(Math.max(0, q - (r.defeito || 0)), v);
    r.vend = v; await req(tx('readwrite').put(r)); aposMudar();
  }
  async function registrarTudo(l, ent) {
    const t = tot(), W = t.preco + t.gar, teste = Vendas.emTeste();
    let rp = l.parcela, rt = l.total, re = ent;
    for (let k = 0; k < itens.length; k++) {
      const it = itens[k], x = lin(it), w = x.preco + x.gar, ult = k === itens.length - 1;
      const p = ult ? rp : Math.round(l.parcela * w / W), tt = ult ? rt : Math.round(l.total * w / W), e = ult ? re : Math.round(ent * w / W);
      rp -= p; rt -= tt; re -= e;
      await Vendas.registrar({ nce: it.nce, produto: it.nome + (it.qtd > 1 ? ` (${it.qtd}x)` : '') + ' [carrinho]', preco: x.preco, tipo: forma, n: l.n, parcela: p, total: tt, garantia: x.gar, seg: it.gar === 'g1' || it.gar === 'g2' ? it.gar : '', entrada: e, simEm: planoSim });
      if (!teste) await marcarVendido(it);
    }
    return teste;
  }

  document.addEventListener('click', async e => {
    const bar = e.target.closest('#cartBar'); if (bar) return abrir();
    if (e.target.closest('#cartAdd')) return window.addCarrinho();
    if (e.target.closest('#cartFechar')) return history.back();
    if ($('#carrinho').hidden) return;
    const b = e.target.closest('button'); if (!b || !$('#carrinho').contains(b)) return;
    const el = $('#cartCorpo');
    if (b.dataset.rm) { itens = itens.filter(i => i.nce !== b.dataset.rm); salvar(); pintar(); if (!itens.length) history.back(); return; }
    if (b.dataset.q) { const it = itens.find(i => i.nce === b.dataset.nce); if (it) { it.qtd = Math.max(1, it.qtd + Number(b.dataset.q)); salvar(); pintar(); } return; }
    if (b.dataset.gar) { const it = itens.find(i => i.nce === b.dataset.nce); if (it) { it.gar = b.dataset.gar; salvar(); pintar(); } return; }
    if (b.dataset.forma) { forma = b.dataset.forma; parcela = 0; pintar(); return; }
    if (b.dataset.ent) { entrada = fmtDin(Number(b.dataset.ent)); pintar(); return; }
    if (b.dataset.n) { parcela = Number(b.dataset.n); pintar(); return; }
    if (b.id === 'cartLimpar') { if (confirm('Esvaziar o carrinho?')) { itens = []; entrada = ''; salvar(); history.back(); } return; }
    if (b.id === 'cartCopiar') {
      const txt = textoPlano(el._r, el._l, el._ent);
      try { await navigator.clipboard.writeText(txt); toast('Plano copiado'); }
      catch { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Plano copiado'); } catch { toast('Não consegui copiar'); } ta.remove(); }
      return;
    }
    if (b.id === 'cartAceitar') {
      if (!window.Vendas || !el._l) return;
      try {
        const teste = await registrarTudo(el._l, el._ent);
        toast(teste ? 'Venda de teste registrada' : 'Venda registrada e marcada como vendida');
        itens = []; entrada = ''; salvar(); history.back(); buscar();
      } catch (er) { toast(er.message || 'Não consegui registrar a venda'); }
    }
  });
  document.addEventListener('input', e => { if (e.target.id === 'cartEnt') { entrada = e.target.value; clearTimeout(window._ce); window._ce = setTimeout(() => { pintar(); const i = $('#cartEnt'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 500); } });
  barra();
})();
