// Conexão compartilhada pelo sistema (index.html) e pelo leitor (scan.html)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, getToken } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, signInWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, setDoc, getDoc, getDocs, deleteDoc, onSnapshot, writeBatch } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { getAI, getGenerativeModel, GoogleAIBackend, Schema } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-ai.js';

// >>> COLE AQUI a chave do site do reCAPTCHA Enterprise (passo 4 do LEIA-ME) <<<
export const CHAVE_RECAPTCHA = '6Lc0-FEuAAAAALUZfBooXiaQ4g9kcVYQzwSjca65';

const firebaseConfig = {
  apiKey: 'AIzaSyAN4PkL3QCnguN6dE2RdqKLiL7Bh0D-ZR8',
  authDomain: 'systemdessascake.firebaseapp.com',
  projectId: 'systemdessascake',
  storageBucket: 'systemdessascake.firebasestorage.app',
  messagingSenderId: '117317585406',
  appId: '1:117317585406:web:0f205a243b53b596dbd8af'
};

const app = initializeApp(firebaseConfig);
const appCheck = CHAVE_RECAPTCHA && initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(CHAVE_RECAPTCHA), isTokenAutoRefreshEnabled: true });
const auth = getAuth(app);
const fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
const ai = getAI(app, { backend: new GoogleAIBackend() });
const RAIZ = ['negocio', 'dessascake'];

export const entrar = () => signInWithPopup(auth, new GoogleAuthProvider());
export const sair = () => signOut(auth);
// só libera quem tem o e-mail confirmado (as regras do banco exigem)
export const aoMudarUsuario = cb => onAuthStateChanged(auth, u => cb(u && u.emailVerified !== false ? u : null));
auth.languageCode = 'pt-BR';
export async function entrarEmail(email, senha) {
  const { user } = await signInWithEmailAndPassword(auth, email, senha);
  if (user.emailVerified !== false) return;
  await sendEmailVerification(user);
  await signOut(auth);
  throw { code: 'confirmar' };
}
export const redefinirSenha = email => sendPasswordResetEmail(auth, email);
export function ligarLogin(form, avisar) {
  const textos = { confirmar: 'Enviamos um link de confirmação para o seu e-mail (veja também o spam). Clique nele e entre de novo.',
    'auth/invalid-credential': 'E-mail ou senha incorretos.', 'auth/invalid-email': 'E-mail inválido.',
    'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos.', 'auth/operation-not-allowed': 'Ative o método E-mail/senha no Firebase.' };
  const falha = e => avisar(textos[e.code] || 'Não foi possível entrar (' + (e.code || e.message) + ').');
  form.onsubmit = async ev => { ev.preventDefault(); avisar('Entrando…'); try { await entrarEmail(form.email.value.trim(), form.senha.value); form.senha.value = ''; } catch (e) { falha(e); } };
  form.querySelector('[data-esqueci]').onclick = async () => {
    const email = form.email.value.trim(); if (!email) return avisar('Digite o e-mail primeiro.');
    try { await redefinirSenha(email); avisar('Se esse e-mail estiver cadastrado, você receberá um link para criar a senha.'); } catch (e) { falha(e); }
  };
}

// dados do sistema: um documento por parte
// grava tudo de uma vez, para nunca salvar um lançamento pela metade
export const gravarPartes = partes => { const lote = writeBatch(fs); Object.entries(partes).forEach(([nome, valor]) => lote.set(doc(fs, ...RAIZ, 'dados', nome), { json: JSON.stringify(valor) })); return lote.commit(); };
export const ouvirDados = (cb, erro) => onSnapshot(collection(fs, ...RAIZ, 'dados'), { includeMetadataChanges: true }, snap => {
  const partes = {};
  snap.forEach(d => { try { partes[d.id] = JSON.parse(d.data().json); } catch (e) {} });
  cb(partes, snap.metadata);
}, erro);
export const lerParte = async nome => { const d = await getDoc(doc(fs, ...RAIZ, 'dados', nome)); return d.exists() ? JSON.parse(d.data().json) : null; };

// notas fiscais (a foto fica em documento separado para a lista carregar leve)
export const novoId = () => doc(collection(fs, ...RAIZ, 'notas')).id;
export const gravarNota = n => { const { id, ...dados } = n; return setDoc(doc(fs, ...RAIZ, 'notas', id), dados); };
export const gravarFoto = (id, fotos) => setDoc(doc(fs, ...RAIZ, 'fotos', id), { fotos });
export const lerFoto = async id => { const d = await getDoc(doc(fs, ...RAIZ, 'fotos', id)); return d.exists() ? d.data().fotos : []; };
export const apagarNota = id => Promise.all([deleteDoc(doc(fs, ...RAIZ, 'notas', id)), deleteDoc(doc(fs, ...RAIZ, 'fotos', id))]);
export const ouvirNotas = (cb, erro) => onSnapshot(collection(fs, ...RAIZ, 'notas'), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), erro);

// ---------- imagem ----------
export function reduzir(fonte, lado, qualidade) {
  const w = fonte.videoWidth || fonte.width, h = fonte.videoHeight || fonte.height, k = Math.min(1, lado / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(fonte, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', qualidade);
}
export const abrirArquivo = arq => createImageBitmap(arq, { imageOrientation: 'from-image' });

// PDF vai para a leitura como está (imagens são reduzidas antes)
export const LIMITE_PDF = 10 * 1024 * 1024;
export const abrirPDF = arq => new Promise((ok, erro) => {
  if (arq.size > LIMITE_PDF) return erro(new Error('PDF muito grande (máximo 10 MB).'));
  const l = new FileReader(); l.onload = () => ok(String(l.result).replace(/^data:[^;]*/, 'data:application/pdf')); l.onerror = () => erro(l.error); l.readAsDataURL(arq);
});
export const ehPDF = arq => arq.type === 'application/pdf' || /\.pdf$/i.test(arq.name || '');

// ---------- leitura da nota ----------
const S = Schema;
const esquema = S.object({ properties: {
  eh_nota: S.boolean(), mercado: S.string(), cnpj: S.string(), data: S.string(), chave: S.string(), total: S.number(),
  itens: S.array({ items: S.object({ properties: {
    numero: S.number(), descricao: S.string(), produto: S.string(), ingrediente: S.boolean(), quantidade_comprada: S.number(),
    tamanho: S.number(), unidade: S.enumString({ enum: ['g', 'kg', 'ml', 'L', 'un'] }), preco_embalagem: S.number(), total_item: S.number()
  } }) })
} });

const MODELOS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash']; // o mais rápido primeiro

// nenhuma espera fica sem limite
const comLimite = (promessa, segundos, mensagem) => new Promise((ok, erro) => {
  const t = setTimeout(() => erro(new Error(mensagem)), segundos * 1000);
  promessa.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); erro(e); });
});

// aoAndar(porcentagem, texto) informa a etapa; sinal permite cancelar
export async function lerNota(imagens, produtos = [], aoAndar = () => {}, sinal) {
  if (!CHAVE_RECAPTCHA) throw new Error('Falta a chave do reCAPTCHA no arquivo firebase.js (passo 4 do LEIA-ME).');
  const pedido = `Você lê cupons e notas fiscais de mercados brasileiros. As imagens são fotos de UMA mesma nota: podem estar em qualquer ordem, repetir trechos, se sobrepor ou ter cortes diferentes. Junte tudo como uma única nota, na ordem impressa, listando cada linha da nota UMA só vez. Dois itens iguais só devem aparecer duas vezes se a nota tiver mesmo duas linhas (números de item diferentes).
Se não for nota ou cupom de compra, responda eh_nota=false e itens vazio. Nunca invente: se algo estiver ilegível, use "" ou 0.
mercado: nome do estabelecimento como impresso. cnpj: só dígitos. data: data da compra em AAAA-MM-DD. chave: chave de acesso de 44 dígitos, se houver. total: valor pago.
Não extraia CPF nem nome do consumidor. Para cada item:
numero: número do item impresso no começo da linha (001, 002...); 0 se não houver ou não der para ler. Nunca numere por conta própria. descricao: texto como impresso. produto: nome curto e genérico em português (ex.: "Leite condensado", "Tomate"), sem marca nem tamanho; se corresponder a um nome desta lista, use exatamente o da lista: ${JSON.stringify(produtos.slice(0, 400))}.
ingrediente: true se serve para receita de confeitaria ou cozinha, ou é embalagem de doces.
Vendido por peso: tamanho=1, unidade="kg", preco_embalagem=preço do kg, quantidade_comprada=peso.
Vendido por unidade: tamanho e unidade = conteúdo da embalagem escrito na descrição (395G -> 395 e "g"); se não houver, 1 e "un". preco_embalagem=preço de uma embalagem já com desconto. quantidade_comprada=número de embalagens.
total_item: valor pago pelo item.`;
  const partes = [pedido, ...imagens.map(u => ({ inlineData: { mimeType: u.slice(5, u.indexOf(';')), data: u.split(',')[1] } }))];
  aoAndar(10, 'Verificando a segurança…');
  try { await comLimite(getToken(appCheck), 25, 'sem resposta'); }
  catch (e) { throw new Error('O App Check falhou. Confira a chave reCAPTCHA registrada no Firebase e o domínio dela. (' + (e.code || e.message) + ')'); }
  let falha;
  for (const [n, model] of MODELOS.entries()) {
    if (sinal?.aborted) break;
    const corte = new AbortController(), cancelar = () => corte.abort();
    sinal?.addEventListener('abort', cancelar);
    try {
      aoAndar(25, n ? 'Tentando de outra forma…' : 'Escaneando fotos…');
      const m = getGenerativeModel(ai, { model, generationConfig: { responseMimeType: 'application/json', responseSchema: esquema, thinkingConfig: { thinkingLevel: 'LOW' } } });
      const demora = 'O escaneamento demorou demais. Verifique a internet e tente de novo.';
      const { stream, response } = await comLimite(m.generateContentStream(partes, { signal: corte.signal }), 45, demora);
      response.catch(() => {});
      let texto = '';
      const leitor = stream[Symbol.asyncIterator]();
      for (;;) {
        const { value, done } = await comLimite(leitor.next(), 60, demora);
        if (done) break;
        texto += value.text();
        const itens = (texto.match(/"descricao"/g) || []).length;
        aoAndar(Math.min(95, 45 + itens * 2), itens ? `Escaneando fotos: ${itens} item(ns)` : 'Escaneando fotos…');
      }
      const r = JSON.parse(texto);
      aoAndar(100, 'Pronto');
      return r;
    } catch (e) { falha = e; corte.abort(); }
    finally { sinal?.removeEventListener('abort', cancelar); }
  }
  throw sinal?.aborted ? new Error('Leitura cancelada.') : falha;
}

// garantia extra: mesma linha (número e valor) vinda de duas fotos entra uma vez só
export function organizar(itens) {
  const vistos = new Set();
  const unicos = itens.filter(i => { if (!(i.numero > 0)) return true; const k = i.numero + '|' + i.total_item; return !vistos.has(k) && vistos.add(k); });
  return unicos.every(i => i.numero > 0) ? unicos.sort((a, b) => a.numero - b.numero) : unicos;
}

// transforma a leitura em nota pendente
export function montarNota(r, id) {
  const n = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
  return {
    id, status: 'pendente', criada: Date.now(),
    market: String(r.mercado || '').slice(0, 60), cnpj: String(r.cnpj || '').replace(/\D/g, ''), chave: String(r.chave || '').replace(/\D/g, ''),
    date: /^\d{4}-\d{2}-\d{2}$/.test(r.data) ? r.data : '', total: n(r.total),
    items: organizar(r.itens || []).slice(0, 200).map(i => ({
      desc: String(i.descricao || '').slice(0, 80), name: String(i.produto || i.descricao || '').slice(0, 60), use: i.ingrediente !== false,
      count: n(i.quantidade_comprada) || 1, qty: n(i.tamanho) || 1, unit: ['g', 'kg', 'ml', 'L', 'un'].includes(i.unidade) ? i.unidade : 'un',
      price: n(i.preco_embalagem), total: n(i.total_item)
    }))
  };
}
