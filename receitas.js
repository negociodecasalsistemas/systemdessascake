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
    nome: S.string(), tipo: S.enumString({ enum: ['principal', 'Recheio', 'Sabor', 'Cobertura'] }), pertence: S.string(), rende: S.number(), modo_preparo: S.string(),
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
export async function lerReceitas(imagens, conhecidos = [], aoAndar = () => {}, sinal, receitas = []) {
  const pedido = `Você lê receitas de confeitaria e cozinha em português do Brasil, escritas à mão ou impressas. As imagens são fotos das mesmas anotações: podem se sobrepor ou repetir trechos. Liste cada receita UMA vez; se houver mais de uma receita diferente, separe.
Se não houver receita nas imagens, responda eh_receita=false e receitas vazio. Nunca invente ingrediente, quantidade ou passo que não esteja escrito.
Palavras ou números RISCADOS são erros corrigidos por quem escreveu: ignore o que está riscado e use a correção escrita ao lado ou acima.
COMO ORGANIZAR (o mais importante). O sistema guarda o prato (ex.: "Coxinha", "Bolo", "Sorvete"), dentro dele os recheios ou sabores, e as coberturas. Devolva um item separado para cada bloco, mesmo que esteja tudo na mesma folha:
- tipo="principal": o prato ou a massa, que vale para qualquer recheio. nome = nome do prato, sem o sabor. pertence="".
- tipo="Recheio": o recheio de um salgado, bolo, torta ou doce. nome = só o nome ("Recheio de frango" vira "Frango"). pertence = nome do prato.
- tipo="Sabor": uma variação de sabor (sorvete, geladinho, mousse, suco) ou quando a folha escrever "sabor". nome = só o sabor. pertence = nome do prato.
- tipo="Cobertura": SOMENTE o que vai por cima de um produto já pronto (bolo, torta, sorvete, donut, brownie) e pode ser trocado por outra cobertura. nome = só o sabor ("Cobertura de morango" vira "Morango"). pertence = nome do prato.
Use o bom senso de confeiteiro: geladinho, sacolé, chup-chup, din-din, suco, vitamina, mousse no pote e salgados NÃO têm cobertura. Calda, creme, caramelo ou base que faz parte do preparo de um sabor entra JUNTO nos ingredientes desse sabor, num item só, mesmo que esteja escrito em bloco separado (ex.: geladinho de pudim com calda de caramelo é um único item "Sabor" nome="Pudim", com todos os ingredientes).
Títulos como "Coxinha de frango", "Bolo de cenoura", "Sorvete de uva", "Pastel de carne" são o prato ("Coxinha", "Bolo", "Sorvete", "Pastel") mais um recheio ou sabor ("Frango", "Cenoura", "Uva", "Carne"). Se der para separar com segurança a massa ou base (bloco próprio, ou ingredientes claramente de massa) do recheio ou sabor, devolva o "principal" só com a massa e um "Recheio" ou "Sabor" com o restante. Se não der para separar, devolva apenas um item "Recheio" ou "Sabor" com todos os ingredientes, nome = o recheio ou sabor e pertence = prato, sem "principal".
Não divida nomes que são um prato só, como "Pão de queijo", "Doce de leite", "Pé de moleque", "Leite ninho".
Se a folha tiver um prato e depois recheios, sabores ou coberturas sem dizer de quê, pertence = o prato dessa folha. Se a folha só tiver um recheio ou cobertura, sem citar o prato, pertence="" (não adivinhe).
Pratos já cadastrados (se for um deles, escreva pertence ou nome exatamente igual): ${JSON.stringify(receitas.slice(0, 200))}.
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

// Garantia: prato que não leva cobertura (geladinho etc.) tem a "cobertura" ou calda juntada ao sabor
function semCobertura(lista) {
  const limpo = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const semTopo = /geladinho|sacole|chup.?chup|din.?din|suco|vitamina/;
  const saida = lista.map(x => ({ ...x, ingredientes: [...x.ingredientes] }));
  for (const c of saida.filter(x => x.tipo === 'Cobertura' && semTopo.test(limpo(x.pertence)))) {
    const sabores = saida.filter(x => x.tipo === 'Sabor' && limpo(x.pertence) === limpo(c.pertence));
    const alvo = sabores.find(x => limpo(x.nome) === limpo(c.nome)) || (sabores.length === 1 ? sabores[0] : null);
    if (!alvo) { c.tipo = 'Sabor'; continue; }
    alvo.ingredientes.push(...c.ingredientes);
    alvo.modo_preparo = [alvo.modo_preparo, c.modo_preparo].filter(Boolean).join('\n\n');
    saida.splice(saida.indexOf(c), 1);
  }
  return saida;
}

export function montarReceitas(r) {
  const n = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
  if (!r?.eh_receita) return [];
  const maiuscula = t => String(t || '').trim().replace(/^./, c => c.toUpperCase()).slice(0, 60);
  const ordem = { principal: 0, Recheio: 1, Sabor: 2, Cobertura: 3 };
  return semCobertura((r.receitas || []).filter(x => x.ingredientes?.length)).slice(0, 10).sort((a, b) => (ordem[a.tipo] || 0) - (ordem[b.tipo] || 0)).map((x, k) => ({
    criada: Date.now() - k, name: maiuscula(String(x.nome || '').replace(/^\s*(receita|recheio|sabor|cobertura|calda)\s+((de|da|do|para)\s+)?/i, '')),
    tipo: String(x.tipo || 'principal'), pertence: maiuscula(x.pertence),  yield: n(x.rende), prep: String(x.modo_preparo || '').slice(0, 5000),
    items: x.ingredientes.slice(0, 60).map(i => ({ raw: String(i.texto || '').slice(0, 100), name: String(i.nome || '').slice(0, 60), qty: n(i.quantidade), unit: UN.includes(i.unidade) ? i.unidade : 'un', approx: !!i.convertido }))
  }));
}

export const gravarLida = r => { const { id, ...dados } = r; return setDoc(id ? doc(fs, ...RAIZ, 'lidas', id) : doc(collection(fs, ...RAIZ, 'lidas')), dados); };
export const apagarLida = id => deleteDoc(doc(fs, ...RAIZ, 'lidas', id));
export const ouvirLidas = (cb, erro) => onSnapshot(collection(fs, ...RAIZ, 'lidas'), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), erro);
