'use strict';
// Tela de entrada: nome + código de vendedor + sigla da loja + senha da loja.
(function () {
  // Lojas liberadas. A senha não fica escrita aqui: só o resumo (SHA-256 de "SIGLA|senha").
  const LOJAS = { AMA: 'c6b2afa4ab7d03db47c87dc9153fcbd79ed486befdebb94b24c7838c91c2eab0' };
  // Acesso de administrador: nome + código + senha de administrador abrem um pacote criptografado com o código da tabela da loja.
  // Nada disso fica legível aqui: sem os três dados certos o pacote não abre.
  const ADMIN = {"salt":"fyrnIoTjE74NO4QgtfdPHA==","iv":"GRVcZGvEWxzPKYBI","ct":"PVLnaO90c0haD9G0piEl5BBji6wxcjy9QEgQy6euK1168X7Wi7ta93ZkuO9apxn+tmcUaBpxvFtK6dlAiHwWT0+1TM5GRFZD/Z6EnSf0fuUyrzsDxobpzV/+"};
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function abrirAdmin(nome, cod, senha) {
    try {
      const k0 = await crypto.subtle.importKey('raw', new TextEncoder().encode(nome.trim().replace(/\s+/g, ' ').toLowerCase() + '|' + cod + '|' + senha), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(ADMIN.salt), iterations: 200000 }, k0, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(ADMIN.iv) }, key, b64(ADMIN.ct))));
    } catch { return null; }
  }
  const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const msg = (t, erro) => { const m = $('#acMsg'); m.textContent = t || ''; m.className = 'hint' + (erro ? ' erro' : ''); };
  const mostrar = v => { $('#acesso').hidden = !v; document.body.style.overflow = v ? 'hidden' : ''; };
  function precisa() { const L = window._lojas; return !(L && L.vendedor() && L.nomeLoja()); }
  $('#acEntrar').onclick = async () => {
    const nome = $('#acNome').value.trim().replace(/\s+/g, ' '), cod = $('#acCod').value.trim().replace(/\s+/g, ''),
      sigla = $('#acLoja').value.trim().toUpperCase().replace(/\s+/g, ''), senha = $('#acSenha').value;
    if (nome.length < 2) return msg('Digite o seu nome.', true);
    if (!cod) return msg('Digite o seu código de vendedor.', true);
    if (!sigla) return msg('Digite a sigla da loja.', true);
    if (!LOJAS[sigla]) return msg('Sigla de loja não cadastrada.', true);
    if (!senha) return msg('Digite a senha da loja.', true);
    msg('Entrando…'); $('#acEntrar').disabled = true;
    try {
      let adm = null;
      if (await sha(sigla + '|' + senha) !== LOJAS[sigla]) {
        adm = await abrirAdmin(nome, cod, senha);
        if (!adm || !adm[sigla]) { $('#acEntrar').disabled = false; return msg('Senha da loja incorreta.', true); }
      }
      if (adm) await window._lojas.acessarAdmin(sigla, adm[sigla], nome, cod); else await window._lojas.acessar(sigla, senha, nome, cod);
      $('#acSenha').value = ''; msg(''); mostrar(false); toast(adm ? 'Bem-vindo, administrador' : 'Bem-vindo, ' + nome);
    } catch (e) { msg(e.offline ? 'Sem internet: conecte e tente de novo.' : 'Erro: ' + (e.message || e), true); }
    $('#acEntrar').disabled = false;
  };
  $('#acVer').onclick = () => { const i = $('#acSenha'), v = i.type === 'password'; i.type = v ? 'text' : 'password'; $('#acVer').textContent = v ? '🙈' : '👁'; $('#acVer').setAttribute('aria-label', v ? 'Esconder senha' : 'Mostrar senha'); };
  ['#acNome', '#acCod', '#acLoja', '#acSenha'].forEach((s, i, a) => $(s).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); i < a.length - 1 ? $(a[i + 1]).focus() : $('#acEntrar').click(); } }));
  // volta a tela de entrada (botão "Trocar de usuário" na tela das lojas)
  window.abrirAcesso = () => { window._lojas.sair(); $('#acNome').value = ''; $('#acCod').value = ''; mostrar(true); };
  const ini = () => { const L = window._lojas, v = L && L.vendedor(); if (v) { $('#acNome').value = v.nome; $('#acCod').value = v.cod; $('#acLoja').value = v.sigla; } mostrar(precisa()); };
  window.verificarAcesso = ini;
})();
