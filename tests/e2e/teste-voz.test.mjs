// B03 · Página de teste de voz e isolamento do service worker
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirAmbiente, novaPagina, estadoBase } from '../helpers/app.mjs';

let amb;
before(async () => { amb = await abrirAmbiente(); });
after(async () => { await amb.fechar(); });

const urlTeste = () => new URL('teste-voz.html', amb.url).href;

test('a página de teste de voz abre e mostra as 10 frases e o resultado', async () => {
  const { contexto, pagina } = await novaPagina(amb, estadoBase());
  await pagina.goto(urlTeste());
  await pagina.waitForSelector('html[data-pronto="1"]');
  assert.equal(await pagina.locator('.frase').count(), 10);
  const rel = await pagina.inputValue('#relatorio');
  assert.match(rel, /Teste de voz Clarea/);
  assert.match(rel, /0 acertos em 0 frases avaliadas/);
  await contexto.close();
});

test('marcar Acertou/Errou entra no resultado, sem reconhecimento de voz no aparelho', async () => {
  const { contexto, pagina } = await novaPagina(amb, estadoBase());
  await pagina.addInitScript(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; });
  await pagina.goto(urlTeste());
  await pagina.waitForSelector('html[data-pronto="1"]');
  assert.match(await pagina.textContent('#aviso'), /não oferece reconhecimento/);
  assert.equal(await pagina.locator('.cartao button.principal').first().isDisabled(), true);
  await pagina.locator('.cartao .certo').first().click();
  await pagina.locator('.cartao .errado').nth(1).click();
  await pagina.click('#tecladoCerto');
  const rel = await pagina.inputValue('#relatorio');
  assert.match(rel, /1 acertos em 2 frases avaliadas/);
  assert.match(rel, /Ditado do teclado: acertou/);
  await contexto.close();
});

test('com reconhecimento simulado, o texto ouvido aparece no resultado', async () => {
  const { contexto, pagina } = await novaPagina(amb, estadoBase());
  await pagina.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        setTimeout(() => {
          const alt = { transcript: 'ligar para o Marcos', confidence: 0.9 };
          const r = [alt]; r.isFinal = true;
          this.onresult({ resultIndex: 0, results: [r] });
          this.onend();
        }, 20);
      }
      abort() {}
    };
  });
  await pagina.goto(urlTeste());
  await pagina.waitForSelector('html[data-pronto="1"]');
  await pagina.locator('.cartao button.principal').first().click();
  await pagina.waitForFunction(() => document.querySelector('#relatorio').value.includes('ligar para o Marcos'));
  assert.match(await pagina.inputValue('#relatorio'), /confiança 90%/);
  await contexto.close();
});

test('visitar a página de teste não estraga o app offline', async () => {
  const { contexto, pagina } = await novaPagina(amb, estadoBase());
  await pagina.goto(amb.url);
  await pagina.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await pagina.goto(urlTeste());
  await pagina.waitForSelector('html[data-pronto="1"]');
  await contexto.setOffline(true);
  await pagina.goto(amb.url, { timeout: 8000 });
  await pagina.waitForSelector('#nav:not([hidden])', { timeout: 5000 });
  await contexto.close();
});

test('dentro do app, usa o motor nativo (plugin simulado) e registra o texto', async () => {
  const { contexto, pagina } = await novaPagina(amb, estadoBase());
  await pagina.addInitScript(() => {
    const ouvintes = {};
    const plugin = {
      available: async () => ({ available: true }),
      getSupportedLanguages: async () => ({ languages: [] }),
      requestPermissions: async () => ({ speechRecognition: 'granted' }),
      addListener: async (nome, fn) => { ouvintes[nome] = fn; return { remove: () => { delete ouvintes[nome]; } }; },
      start: async (op) => {
        window.__opcoes = op;
        setTimeout(() => {
          ouvintes.listeningState && ouvintes.listeningState({ status: 'started' });
          ouvintes.partialResults && ouvintes.partialResults({ matches: ['cobrar o fornecedor'] });
          ouvintes.listeningState && ouvintes.listeningState({ status: 'stopped' });
        }, 20);
      },
      stop: async () => {},
    };
    window.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { SpeechRecognition: plugin } };
  });
  await pagina.goto(urlTeste());
  await pagina.waitForSelector('html[data-pronto="1"]');
  assert.match(await pagina.textContent('#aviso'), /Motor nativo do app disponível/);
  await pagina.locator('.cartao button.principal').first().click();
  await pagina.waitForFunction(() => document.querySelector('#relatorio').value.includes('cobrar o fornecedor'));
  const rel = await pagina.inputValue('#relatorio');
  assert.match(rel, /\[nativo\]/);
  assert.match(rel, /Motor nativo \(app\): disponível/);
  assert.equal(await pagina.evaluate(() => window.__opcoes.language), 'pt-BR');
  await contexto.close();
});
