# Consulta Tabela — by ronaldodev

App para o celular (PWA) para consultar produtos, saldo, preço e seguro da loja, e simular o parcelamento.

Link: https://christian405893.github.io/consultaProduct/

## Primeiro acesso
1. Abra o link no celular.
2. Digite seu **nome**, seu **código de vendedor**, a **sigla da loja** (AMA) e a **senha da loja**. O botão 👁 mostra a senha.
3. Pronto: o app guarda seu acesso neste aparelho. Para trocar de usuário, toque no botão da loja (canto de cima) e depois em "Trocar de usuário".

Dica: no Chrome, menu ⋮ → "Adicionar à tela inicial" para abrir como aplicativo.

## 1) A tabela da loja
A tabela chega sozinha: depois do login, ela aparece na busca, com saldo, preço e GE1/GE2.
Quando o Christian atualiza a tabela, aparece um aviso **"Tabela atualizada"** no topo. Toque em **Atualizar tabela** e, em 📋 Tabela, veja o log do que mudou.
Em 📋 Tabela também tem **📄 Tabela completa (folha A4)**: todos os produtos numa folha, para ver, imprimir ou salvar em PDF.

## 2) Pesquisar produtos
1. Toque em **🔍 Buscar**.
2. Digite qualquer parte: **NCE**, **descrição**, **grupo**, cor, preço ou saldo.
   - Exemplos: `fogao atlas` · `200974` · `grupo 2 branco` · `1799` · `saldo 1`
3. Toque no produto para ver estoque, quebrados, preço e seguros de 1 e 2 anos.

## Simular e gerar plano
1. Dentro do produto, toque em **Simular** (verde): escolha Crediário ou Cartão, o seguro e a entrada.
2. Toque em **Gerar plano**: aparece um card em letra grande com NCE, descrição, valor à vista, parcelas e valor total. Troque o número de parcelas nos botões.
3. Toque em **Copiar plano** e cole no WhatsApp para a análise.

Juros: crediário 9,9% ao mês a partir da 4ª parcela; cartão 2,92% ao mês de 7x a 12x (até 6x sem juros).

## Etiquetas
Cada produto mostra a loja (AMA), o grupo, a cor e a data em que a tabela foi atualizada.

## Para quem mantém o projeto
- Publicar: GitHub Desktop → Commit → Push. Espere ~2 minutos e recarregue (a versão aparece no topo e no rodapé).
- Não use "Limpar dados" do navegador: apaga o que está salvo no aparelho.
- Os arquivos semanais `tabela-AAAA…json` têm: loja, dia, produtos (grupo, NCE, cor, descrição, saldo, preço, cubagem) e seguros (grupo, NCE, descrição, 1 ano, 2 anos).
- Sincronização entre aparelhos: Firebase (ver `NUVEM-LEIA-ME.txt`).
