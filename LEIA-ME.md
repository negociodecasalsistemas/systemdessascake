# Dessa's Cake: como ligar o Firebase

Projeto: systemdessascake (console.firebase.google.com). Os nomes de menu podem mudar um pouco.

## 1. Login
Authentication > Começar > Método de login: ative **E-mail/senha** e **Google**.

Para o e-mail Yahoo: aba Usuários > Adicionar usuário > `andressavalerio@yahoo.com` com uma senha provisória.
Na tela do sistema, a dona do e-mail clica em "Criar ou recuperar senha" e define a própria senha pelo link recebido.

## 2. Banco de dados
Firestore Database > Criar banco de dados > modo de produção.
Depois, aba Regras: apague tudo, cole o conteúdo de `firestore.rules` e clique em Publicar.
Para liberar mais alguém, acrescente o e-mail na lista.

## 3. Publicar os arquivos
Envie `index.html`, `scan.html` e `firebase.js` juntos, na mesma pasta, para o GitHub Pages ou a Vercel.
Abrir com dois cliques no computador não funciona: precisa do endereço https.
Anote o domínio (ex.: `dessascake.vercel.app`).

Em Authentication > Configurações > Domínios autorizados, adicione esse domínio.

## 4. Proteção App Check (obrigatória para a leitura das notas)
1. Acesse console.cloud.google.com/security/recaptcha, com o projeto systemdessascake selecionado.
   Ative a API reCAPTCHA Enterprise se pedir.
2. Crie uma chave do tipo Web (site), com o seu domínio. Deixe a opção de desafio com caixa desmarcada.
3. No Firebase: Segurança > App Check > Apps > registre o app Web com reCAPTCHA Enterprise e cole a chave.
4. Abra `firebase.js`, cole a mesma chave em `CHAVE_RECAPTCHA = ''` e publique o arquivo de novo.

## 5. Leitura por IA
Serviços de IA > AI Logic > Começar > escolha **Gemini Developer API** (tem nível gratuito).

## 6. Usar
- Computador: abra o endereço do site e entre com o e-mail e a senha.
- Celular: abra `seu-endereco/scan.html`, entre com o mesmo e-mail e permita a câmera.
  No menu do navegador, "Adicionar à tela de início" cria um ícone.
- Dados que você já cadastrou na versão anterior: faça Backup nela e use Backup > Restaurar na nova.

## Teste antes de confiar
Leia 3 ou 4 notas de mercados diferentes e compare item por item com o papel.
