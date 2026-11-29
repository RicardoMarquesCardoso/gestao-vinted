// Listas de promoções de várias lojas (Continente + El Corte Inglés, pedido do Ricardo a 28/11/2026),
// com dados fictícios e Supabase simulado (ver comum.mjs):
//   - o Painel mostra só a lista mais recente de cada loja;
//   - o Vale a pena? mostra as duas lojas no seletor; trocar de loja muda a lista e o desconto extra
//     (Continente 10%, El Corte Inglés 0%); a loja escolhida fica lembrada neste dispositivo;
//   - o nome da loja escrito de outra forma (sem acento, minúsculas) é a mesma loja.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { abrirApp, abrirBrowser, dia, fecharTudo, irPara, produtoBase, verificarSemFugas } from './comum.mjs';

let browser;
before(async () => { browser = await abrirBrowser(); });
after(async () => { await fecharTudo(browser); });

const ha = (min) => new Date(Date.now() - min * 60000).toISOString();
const dados = {
  // Um produto qualquer, para o Painel não abrir em "Ainda não há dados"
  pessoas: [{ id: 'pes1', nome: 'Pessoa Teste' }],
  produtos: [{ ...produtoBase, id: 'p1', nome: 'Produto Teste', tema: 'Teste', data_compra: dia(10), preco_compra: 20, estado: 'por_anunciar' }],
  definicoes: [
    {
      chave: 'promocoes',
      valor: [
        // A mais recente de todas: El Corte Inglés (2 sets)
        { id: 'eci2', recebida: ha(10), loja: 'El Corte Inglés', itens: [{ set: '75192', pvp: 849.99, preco: 799.99, url: 'https://loja.exemplo.pt/lego-75192' }, { set: '10270', pvp: 199.99, url: 'javascript:alert(1)' }] },
        // Continente (3 sets)
        { id: 'con2', recebida: ha(20), loja: 'Continente', itens: [{ set: '75192', desconto: 30 }, { set: '10270' }, { set: '21318' }] },
        // Listas anteriores das mesmas lojas, com o nome escrito de outra forma: não aparecem
        { id: 'eci1', recebida: ha(60 * 24), loja: 'el corte ingles', itens: [{ set: '75192' }] },
        { id: 'con1', recebida: ha(60 * 25), loja: 'continente', itens: [{ set: '75192' }] },
      ],
    },
  ],
};

const loja = (page) => page.getByLabel('Loja');
const extra = (page) => page.getByLabel('Desconto extra');
const nota = async (page) => (await page.locator('p.nota').filter({ hasText: 'Lista de' }).first().textContent()).replace(/\s+/g, ' ');

test('várias lojas: Painel com a última de cada loja; seletor, desconto extra e loja lembrada', async () => {
  const app = await abrirApp(browser, { dados, rota: '#/', esperar: 'Promoções' });
  try {
    const { page } = app;

    // Painel: uma linha por loja, só a lista mais recente
    const linhas = page.locator('li.promo-linha');
    assert.equal(await linhas.count(), 2, 'uma linha por loja');
    assert.match(await linhas.nth(0).textContent(), /El Corte Inglés.*2 sets/);
    assert.match(await linhas.nth(1).textContent(), /Continente.*3 sets/);

    // Vale a pena?: abre na loja da lista mais recente (El Corte Inglés), sem desconto extra
    await irPara(page, '#/avaliar');
    await loja(page).waitFor();
    assert.deepEqual(await loja(page).locator('option').allTextContents(), ['El Corte Inglés', 'Continente', 'Outra lista']);
    assert.equal(await loja(page).inputValue(), 'El Corte Inglés');
    assert.equal(await extra(page).inputValue(), '0');
    assert.match(await nota(page), /2 sets/);

    // Trocar para o Continente: outra lista e 10% extra
    await loja(page).selectOption('Continente');
    await page.waitForTimeout(300);
    assert.equal(await extra(page).inputValue(), '10');
    assert.match(await nota(page), /3 sets/);

    // A loja escolhida fica lembrada: ao voltar ao ecrã abre no Continente
    await irPara(page, '#/');
    await irPara(page, '#/avaliar');
    await loja(page).waitFor();
    assert.equal(await loja(page).inputValue(), 'Continente');
    assert.equal(await extra(page).inputValue(), '10');

    // E de volta ao El Corte Inglés: 0% extra
    await loja(page).selectOption('El Corte Inglés');
    await page.waitForTimeout(300);
    assert.equal(await extra(page).inputValue(), '0');
    assert.match(await nota(page), /2 sets/);

    // Tocar na linha do Continente no Painel abre essa loja, mesmo com outra lembrada
    await irPara(page, '#/');
    await page.locator('li.promo-linha').nth(1).locator('button.linha-botao').click();
    await loja(page).waitFor();
    assert.equal(await loja(page).inputValue(), 'Continente');

    assert.deepEqual(app.errosJs, []);
    assert.deepEqual(app.escritas.filter((e) => !e.includes('historico')), [], 'ver listas não grava nada');
    verificarSemFugas(assert, app);
  } finally {
    await app.ctx.close();
  }
});

test('link da loja: o nome do set abre a página da loja noutro separador, sem abrir o detalhe', async () => {
  const app = await abrirApp(browser, { dados, rota: '#/', esperar: 'Promoções' });
  try {
    const { page } = app;
    await irPara(page, '#/avaliar');
    await loja(page).waitFor();
    await loja(page).selectOption('El Corte Inglés');
    await page.waitForTimeout(300);
    const links = page.locator('a.avaliar-link-loja');
    // Só o 75192 tem um link válido; o "javascript:" do 10270 é ignorado
    assert.equal(await links.count(), 1);
    assert.equal(await links.first().getAttribute('href'), 'https://loja.exemplo.pt/lego-75192');
    assert.equal(await links.first().getAttribute('target'), '_blank');
    assert.match(await links.first().getAttribute('rel'), /noopener/);
    // Clicar no link não abre o detalhe do set (a página nova é bloqueada pelo teste: nada sai para fora)
    await page.context().route('https://loja.exemplo.pt/**', (r) => r.fulfill({ status: 200, body: 'ok' }));
    const [nova] = await Promise.all([page.context().waitForEvent('page'), links.first().click()]);
    await nova.close();
    assert.equal(await page.locator('.janela, [role="dialog"]').count(), 0, 'o detalhe não abriu');
    // Tocar no resto da linha continua a abrir o detalhe
    await page.locator('li.avaliar-linha-promo').filter({ has: links.first() }).locator('strong').first().click();
    await page.locator('[role="dialog"]').waitFor();
    await page.keyboard.press('Escape');
    // O Continente não manda links: nenhum nome é link
    await loja(page).selectOption('Continente');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('a.avaliar-link-loja').count(), 0);
    assert.deepEqual(app.errosJs, []);
    verificarSemFugas(assert, app);
  } finally {
    await app.ctx.close();
  }
});
