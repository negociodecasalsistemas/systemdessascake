// Leitura de receitas (inclusive escritas à mão). Usa a mesma conexão do firebase.js.
import './firebase.js';
import { getApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { getFirestore, doc, collection, setDoc, deleteDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { getAI, getGenerativeModel, GoogleAIBackend, Schema as S } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-ai.js';

const fs = getFirestore(getApp());
const ai = getAI(getApp(), { backend: new GoogleAIBackend() });
const RAIZ = ['negocio', 'dessascake'];
const UN = ['g', 'kg', 'ml', 'L', 'un'];

const ING = () => S.array({ items: S.object({ properties: {
  texto: S.string(), nome: S.string(), quantidade: S.number(), unidade: S.enumString({ enum: UN }), convertido: S.boolean()
} }) });

const esquema = S.object({ properties: {
  eh_receita: S.boolean(),
  receitas: S.array({ items: S.object({ properties: {
    nome: S.string(), tipo: S.enumString({ enum: ['principal', 'Recheio', 'Sabor', 'Cobertura'] }), pertence: S.string(), rende: S.number(), modo_preparo: S.string(),
    ingredientes: ING(),
    preparos: S.array({ items: S.object({ properties: {
      nome: S.string(), rende_g: S.number(), usa_direto_g: S.number(), usa_direto_fracao: S.number(), modo_preparo: S.string(), ingredientes: ING(),
      leva_preparos: S.array({ items: S.object({ properties: { nome: S.string(), gramas: S.number() } }) })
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
  const pedido = `Você lê receitas de confeitaria e cozinha em português do Brasil, escritas à mão ou impressas. Os arquivos (fotos ou PDF, todas as páginas) são das mesmas anotações: podem se sobrepor ou repetir trechos. Liste cada receita UMA vez; se houver mais de uma receita diferente, separe.
Se não houver receita nas imagens, responda eh_receita=false e receitas vazio. Nunca invente ingrediente, quantidade ou passo que não esteja escrito.
Palavras ou números RISCADOS são erros corrigidos por quem escreveu: ignore o que está riscado e use a correção escrita ao lado ou acima.
COMO ORGANIZAR (o mais importante).
Tudo o que foi enviado junto tem UMA só finalidade: um único produto ou prato. Nunca trate as imagens como produtos diferentes: o que não for variação (recheio, sabor) é preparo ou base desse mesmo produto.
PRIMEIRO veja se é uma receita COMPOSTA: um produto feito de vários preparos que entram TODOS juntos nele (ex.: bolo com massa, redução, brigadeiro, recheio e calda). Nesse caso devolva UM só item, tipo="principal", nome = nome do produto, pertence="", rende = fatias ou unidades do produto, ingredientes=[] (tudo vai dentro de preparos), modo_preparo = a montagem. Cada preparo da folha vira um item em "preparos", com o MESMO nome e na MESMA ordem da folha, sem juntar, renomear nem criar outros:
- rende_g: quanto o preparo inteiro rende, se estiver escrito; senão 0.
- ingredientes: só os ingredientes comprados desse preparo, nas quantidades da receita inteira (não reduza pela parte usada).
- leva_preparos: quando um preparo leva outro preparo da folha como ingrediente (ex.: "534 g de brigadeiro branco"), registre aqui o nome exato e os gramas, e NÃO repita em ingredientes.
- usa_direto_g: quantos gramas desse preparo vão DIRETO no produto final, somando todas as camadas e coberturas (ex.: "2 camadas" de cerca de 320 g cada = 640 quando isso bate com o rendimento do preparo). Se o preparo só entra dentro de outro preparo, use 0.
- usa_direto_fracao: use no lugar dos gramas quando a folha disser "metade" (0.5), "toda" (1) etc.; senão 0.
- Se houver ficha de custo ou precificação dizendo quanto de cada preparo entra no produto, siga a ficha. A ficha e seus campos em branco não são receitas. Opcionais ("se colocar por cima") não entram na conta.
SENÃO, se forem variações que se ESCOLHEM (um sabor OU outro, um recheio OU outro), ou receitas soltas, use as regras abaixo, com preparos=[]. O sistema guarda o prato (ex.: "Coxinha", "Bolo", "Sorvete"), dentro dele os recheios ou sabores, e as coberturas. Devolva um item separado para cada bloco, mesmo que esteja tudo na mesma folha:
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
  const partes = [pedido, ...imagens.map(u => ({ inlineData: { mimeType: u.slice(5, u.indexOf(';')), data: u.split(',')[1] } }))];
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

const limpa = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// preparos de uma receita composta: rendimento, fração que vai direto e o que entra dentro de quê
function montarPreparos(lista, n, linha) {
  const ps = (lista || []).slice(0, 20).map(x => ({ x, name: String(x.nome || 'Preparo').slice(0, 60), rende: n(x.rende_g), prep: String(x.modo_preparo || '').slice(0, 2000) }));
  const contem = ps.map(p => (p.x.leva_preparos || []).map(c => ({ nome: String(c.nome || '').slice(0, 60), g: n(c.gramas) })).filter(c => c.g && ps.some(o => o !== p && limpa(o.name) === limpa(c.nome))));
  ps.forEach((p, i) => { if (!p.rende) p.rende = Math.round([...(p.x.ingredientes || []).filter(g => ['g', 'ml'].includes(g.unidade)).map(g => n(g.quantidade)), ...contem[i].map(c => c.g)].reduce((a, b) => a + b, 0)); });
  return ps.map((p, i) => {
    const dentro = contem.flat().filter(c => limpa(c.nome) === limpa(p.name)).reduce((a, c) => a + c.g, 0);
    let usa = n(p.x.usa_direto_fracao) ? n(p.x.usa_direto_fracao) * p.rende : n(p.x.usa_direto_g);
    if (dentro && Math.abs(usa - dentro) <= 2) usa = 0;          // não contar duas vezes o que já está dentro de outro
    if (!usa && !dentro) usa = p.rende;                          // sem indicação: vai tudo
    if (p.rende && Math.abs(usa - p.rende) <= p.rende * .02) usa = p.rende;
    return { name: p.name, rende: p.rende, usa: Math.round(usa * 10) / 10, contem: contem[i], prep: p.prep };
  });
}

function separar(r) {
  const n = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
  if (!r?.eh_receita) return [];
  const maiuscula = t => String(t || '').trim().replace(/^./, c => c.toUpperCase()).slice(0, 60);
  const ordem = { principal: 0, Recheio: 1, Sabor: 2, Cobertura: 3 };
  const linha = i => ({ raw: String(i.texto || '').slice(0, 100), name: String(i.nome || '').slice(0, 60), qty: n(i.quantidade), unit: UN.includes(i.unidade) ? i.unidade : 'un', approx: !!i.convertido });
  const lista = (r.receitas || []).map(x => {
    const ps = x.preparos || [];
    if (ps.length && (x.tipo || 'principal') === 'principal') return x;
    return { ...x, preparos: [], ingredientes: [...(x.ingredientes || []), ...ps.flatMap(p => p.ingredientes || [])] };
  }).filter(x => x.ingredientes?.length || x.preparos?.length);
  return semCobertura(lista.map(x => ({ ...x, ingredientes: x.ingredientes || [] }))).slice(0, 10).sort((a, b) => (ordem[a.tipo] || 0) - (ordem[b.tipo] || 0)).map((x, k) => ({
    criada: Date.now() - k, name: maiuscula(String(x.nome || '').replace(/^\s*(receita|recheio|sabor|cobertura|calda)\s+((de|da|do|para)\s+)?/i, '')),
    tipo: String(x.tipo || 'principal'), pertence: maiuscula(x.pertence),  yield: n(x.rende), prep: String(x.modo_preparo || '').slice(0, 5000),
    preparos: montarPreparos(x.preparos, n, linha),
    items: [...x.ingredientes.map(linha), ...(x.preparos || []).slice(0, 20).flatMap((p, k) => (p.ingredientes || []).map(i => ({ ...linha(i), pr: k })))].slice(0, 90)
  }));
}

export const gravarLida = r => { const { id, ...dados } = r; return setDoc(id ? doc(fs, ...RAIZ, 'lidas', id) : doc(collection(fs, ...RAIZ, 'lidas')), dados); };
export const apagarLida = id => deleteDoc(doc(fs, ...RAIZ, 'lidas', id));
export const ouvirLidas = (cb, erro) => onSnapshot(collection(fs, ...RAIZ, 'lidas'), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), erro);

// junta tudo numa receita só: base e preparos (entram juntos) + variações (recheios, sabores, coberturas)
export function montarReceitas(r) {
  const lista = separar(r);
  if (!lista.length) return [];
  const bases = lista.filter(x => x.tipo === 'principal'), vars = lista.filter(x => x.tipo !== 'principal');
  const base = bases[0];
  const preparos = [...(base?.preparos || [])], items = [...(base?.items || [])], variacoes = [];
  for (const extra of bases.slice(1)) {
    const k = preparos.length;
    if (extra.preparos.length) { preparos.push(...extra.preparos); items.push(...extra.items.map(i => i.pr === undefined ? i : { ...i, pr: i.pr + k })); }
    else { preparos.push({ name: extra.name || 'Preparo', rende: 0, usa: 0, contem: [], prep: extra.prep }); items.push(...extra.items.map(i => ({ ...i, pr: k }))); }
  }
  vars.forEach((x, v) => { variacoes.push({ tipo: x.tipo, name: x.name || x.tipo, yield: x.yield, prep: x.prep }); items.push(...x.items.map(i => ({ ...i, v }))); });
  return [{ criada: Date.now(), tipo: 'principal', pertence: '', name: base?.name || vars.find(x => x.pertence)?.pertence || '',
    yield: base?.yield || Math.max(0, ...vars.map(x => x.yield)), prep: base?.prep || '', preparos, variacoes, items }];
}
