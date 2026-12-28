// Leitura de receitas (inclusive escritas à mão). Usa a mesma conexão do firebase.js.
import './firebase.js';
import { getApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { getFirestore, doc, collection, setDoc, deleteDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { getAI, getGenerativeModel, GoogleAIBackend, Schema as S } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-ai.js';

const fs = getFirestore(getApp());
const ai = getAI(getApp(), { backend: new GoogleAIBackend() });
const RAIZ = ['negocio', 'dessascake'];
const UN = ['g', 'kg', 'ml', 'L', 'un'];

const esquema = S.object({ properties: {
  eh_receita: S.boolean(),
  receitas: S.array({ items: S.object({ properties: {
    nome: S.string(), rende: S.number(), modo_preparo: S.string(),
    ingredientes: S.array({ items: S.object({ properties: {
      texto: S.string(), nome: S.string(), quantidade: S.number(), unidade: S.enumString({ enum: UN }), convertido: S.boolean()
    } }) })
  } }) })
} });

// para letra à mão, o modelo mais cuidadoso vai primeiro
const MODELOS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];

const comLimite = (promessa, segundos) => new Promise((ok, erro) => {
  const t = setTimeout(() => erro(new Error('A leitura demorou demais. Verifique a internet e tente de novo.')), segundos * 1000);
  promessa.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); erro(e); });
});

// conhecidos: [{nome, medida: 'g'|'ml'|'un'|''}]
export async function lerReceitas(imagens, conhecidos = [], aoAndar = () => {}, sinal) {
  const pedido = `Você lê receitas de confeitaria e cozinha em português do Brasil, escritas à mão ou impressas. As imagens são fotos das mesmas anotações: podem se sobrepor ou repetir trechos. Liste cada receita UMA vez; se houver mais de uma receita diferente, separe.
Se não houver receita nas imagens, responda eh_receita=false e receitas vazio. Nunca invente ingrediente, quantidade ou passo que não esteja escrito.
Palavras ou números RISCADOS são erros corrigidos por quem escreveu: ignore o que está riscado e use a correção escrita ao lado ou acima.
nome: título da receita, sem a expressão "Receita de", com a ortografia corrigida e inicial maiúscula (ex.: "Receita de coxinha de frando" vira "Coxinha de frango"). Sem título, use "".
rende: quantas unidades ou porções a receita diz que rende; 0 se não disser.
modo_preparo: o passo a passo como escrito, sem o que está riscado; "" se não houver.
Para cada ingrediente:
texto: a linha como foi escrita (sem o riscado).
nome: só o ingrediente, sem quantidade, unidade nem "de", ortografia corrigida (ex.: "1ml de oleo" vira nome="Óleo", quantidade=1, unidade="ml"). Se for o mesmo ingrediente de um desta lista, use exatamente o nome da lista: ${JSON.stringify(conhecidos.slice(0, 400))}.
quantidade e unidade: separe o número da unidade mesmo se estiverem grudados. Frações como 1/2 viram 0.5. Itens contados (ovos, gemas) usam "un".
Medidas caseiras (xícara, colher, copo, lata, caixinha, pitada, dente) devem ser convertidas com convertido=true, usando a medida que o ingrediente tem na lista quando houver; senão g para sólidos e ml para líquidos. Referências: xícara = 240 ml (farinha 120 g, açúcar 180 g, chocolate em pó 90 g, manteiga 200 g); colher de sopa = 15 ml (sólidos 12 g); colher de chá = 5 ml (sólidos 4 g); lata de leite condensado = 395 g; caixinha de creme de leite = 200 g; pitada = 1 g.
Quando não houver quantidade ("a gosto"), use quantidade=0. Caso contrário convertido=false.`;
  const partes = [pedido, ...imagens.map(u => ({ inlineData: { mimeType: 'image/jpeg', data: u.split(',')[1] } }))];
  aoAndar(15, 'Preparando…');
  let falha;
  for (const [n, model] of MODELOS.entries()) {
    if (sinal?.aborted) break;
    const corte = new AbortController(), cancelar = () => corte.abort();
    sinal?.addEventListener('abort', cancelar);
    try {
      aoAndar(25, n ? 'Tentando de outra forma…' : 'Escaneando fotos…');
      const m = getGenerativeModel(ai, { model, generationConfig: { responseMimeType: 'application/json', responseSchema: esquema, thinkingConfig: { thinkingLevel: 'LOW' } } });
      const { stream, response } = await comLimite(m.generateContentStream(partes, { signal: corte.signal }), 60);
      response.catch(() => {});
      let texto = '';
      const leitor = stream[Symbol.asyncIterator]();
      for (;;) {
        const { value, done } = await comLimite(leitor.next(), 60);
        if (done) break;
        texto += value.text();
        const itens = (texto.match(/"texto"/g) || []).length;
        aoAndar(Math.min(95, 45 + itens * 3), itens ? `Escaneando fotos: ${itens} ingrediente(s)` : 'Escaneando fotos…');
      }
      const r = JSON.parse(texto);
      aoAndar(100, 'Pronto');
      return r;
    } catch (e) { falha = e; corte.abort(); }
    finally { sinal?.removeEventListener('abort', cancelar); }
  }
  throw sinal?.aborted ? new Error('Leitura cancelada.') : falha;
}

export function montarReceitas(r) {
  const n = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
  if (!r?.eh_receita) return [];
  return (r.receitas || []).filter(x => x.ingredientes?.length).slice(0, 10).map(x => ({
    criada: Date.now(), name: String(x.nome || '').replace(/^\s*receita\s+(de|da|do)?\s*/i, '').replace(/^./, c => c.toUpperCase()).slice(0, 60),
    yield: n(x.rende), prep: String(x.modo_preparo || '').slice(0, 5000),
    items: x.ingredientes.slice(0, 60).map(i => ({ raw: String(i.texto || '').slice(0, 100), name: String(i.nome || '').slice(0, 60), qty: n(i.quantidade), unit: UN.includes(i.unidade) ? i.unidade : 'un', approx: !!i.convertido }))
  }));
}

export const gravarLida = r => { const { id, ...dados } = r; return setDoc(id ? doc(fs, ...RAIZ, 'lidas', id) : doc(collection(fs, ...RAIZ, 'lidas')), dados); };
export const apagarLida = id => deleteDoc(doc(fs, ...RAIZ, 'lidas', id));
export const ouvirLidas = (cb, erro) => onSnapshot(collection(fs, ...RAIZ, 'lidas'), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), erro);
