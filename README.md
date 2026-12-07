# Sistema de Agendamento — Mirian Ramos Nail Design (Vercel)

Um só site, um só link público, com tudo o que o sistema anterior tinha —
e corrigindo o único defeito dele: agora a cliente entra pelo link público
e agenda, e a Mirian vê tudo na área privada dela.

- **Página pública** (`/`): a cliente escolhe o procedimento, o dia e o
  horário, informa nome completo, WhatsApp e data de nascimento, escolhe o
  pagamento, confirma e baixa a confirmação e o lembrete.
- **Área da Mirian** (`/admin`): só com a senha dela. Agenda, clientes,
  relatório, finanças, estoque, procedimentos, fotos e configurações.
- **Bloqueio de horário no servidor**: quando uma cliente agenda, aquele
  horário, naquele dia, fica indisponível para qualquer outra cliente na
  hora. Quando acabam os horários do dia, o dia aparece como **Esgotado**.
  A verificação é feita no servidor (API), não só no navegador — duas
  clientes clicando ao mesmo tempo não pegam o mesmo horário.
- **Google Agenda automático**: cada agendamento confirmado cria um evento
  na agenda dela (`studiomrnails7@gmail.com`), com nome da cliente,
  procedimento, dia/horário (2h), WhatsApp, valor e **status do pagamento**
  (sinal 50% / Pix integral / pagar no dia), e o endereço como local.
- **Banco de dados**: Vercel KV (Redis gerenciado da Vercel). Persiste entre
  deploys. Nada fica só no navegador da cliente.

## O que está dentro

```
sistema-vercel/
├── package.json          dependências (@vercel/kv, @vercel/blob, googleapis)
├── vercel.json           funções serverless (30s) + rota /admin
├── .env.example          variáveis de ambiente (sem nenhum segredo)
├── .gitignore
├── api/
│   ├── _lib.js           config, serviços, bloqueio, senha (hash), Google Agenda
│   ├── public.js         API pública: config, disponibilidade, fotos, reserva
│   └── admin.js          API privada: agenda, clientes, relatório, finanças,
│                         despesas, estoque, procedimentos, fotos, configurações
└── public/
    ├── index.html        página pública da cliente
    ├── client.js         calendário, pagamento, progresso salvo, .ics, confirmação
    ├── admin.html        área da Mirian
    ├── admin.js          agenda, clientes, finanças, estoque, fotos, configurações
    └── style.css         bege, verde oliva e dourado — claro e refinado
```

## Dados da Mirian (já no código, como valores iniciais)

- Serviços: Alongamento + Nail Art R$ 170 · Alongamento Simples R$ 140 ·
  Blindagem R$ 90 · Esmaltação em Gel R$ 60 · Manutenção + Nail Art R$ 140 ·
  Manutenção Simples R$ 120 · Remoção de esmaltação em gel R$ 50 ·
  Remoção de alongamento R$ 80. Duração 1h30 a 2h.
- Horários: seg a sex 18:30 e 20:00 · sábado 14:00, 16:00, 18:00 e 20:00 ·
  domingo fechado.
- Endereço: Rua Santa Fé, 242S, Centro, Lucas do Rio Verde, CEP 78460-019.
- WhatsApp: (79) 99862-8286.
- Pagamento (a cliente escolhe primeiro): Pix sinal de 50% (sem desconto,
  resto no dia) · Pix integral com 5% de desconto (mostra valor original e
  valor com desconto) · pagar no dia. No modo festivo, só Pix.
- **Data de início: 25/01/2027** (padrão). Antes dessa data nenhum dia pode
  ser agendado. A Mirian muda a data em Área da Mirian → Configurações →
  "Data de início dos atendimentos", quando confirmar a data exata.

## Deploy na Vercel — passo a passo (login com GitHub)

A Mirian entra na Vercel com a conta do GitHub dela, como já faz no Netlify.
Nada é publicado agora por este projeto — estes são os passos para o
agente (ou ela) publicar depois.

1. **Colocar o código no GitHub**: criar um repositório no GitHub dela e
   enviar esta pasta `sistema-vercel` (ou o conteúdo dela na raiz do repo).
   Não enviar `.env` nem nenhuma senha/chave — só o código.
2. **Entrar na Vercel** em https://vercel.com → "Log in with GitHub" →
   autorizar com a conta do GitHub dela.
3. **Importar o projeto**: "Add New… → Project" → escolher o repositório
   do GitHub → "Import". Framework: deixe "Other". Não precisa mudar nada.
4. **Criar o banco de dados (Vercel KV, gratuito)** — antes ou depois do
   primeiro deploy:
   - No painel do projeto: Storage → "Create Database" → **KV** → criar.
   - Ao criar, a Vercel preenche sozinha as variáveis `KV_URL`,
     `KV_REST_API_URL`, `KV_REST_API_TOKEN` e `KV_REST_API_READ_ONLY_TOKEN`.
   - Sem o KV o site abre, mas nenhuma reserva é salva. É o passo mais
     importante.
5. **Fotos dos procedimentos (opcional, gratuito)**: Storage → "Create
   Database" → **Blob** → criar. A variável `BLOB_READ_WRITE_TOKEN` é
   preenchida sozinha. Sem o Blob, o envio de foto na admin mostra um
   aviso e a foto não é salva — o resto funciona.
6. **Deploy**: "Deploy". A Vercel dá o link, por exemplo
   `https://agendamento-mirian-ramos.vercel.app`. Esse é o link público
   para a bio e o WhatsApp. Dá para trocar o nome em Settings → Domains.
7. **Testar**: abrir o link, agendar um horário de teste, ver se ele some
   para outra pessoa, e abrir `/admin` para criar a senha.

## Primeiro acesso da Mirian (senha da área privada)

1. Abrir `https://SEU-SITE.vercel.app/admin`.
2. Na primeira vez aparece "crie a sua senha" (mínimo 6 caracteres).
   Criar e guardar bem.
3. A senha é guardada **só como hash** (scrypt com salt) no Vercel KV.
   Ninguém — nem quem olha o código — vê a senha.
4. A sessão dura 30 minutos e **sair da aba desloga**: ao sair da área,
   ela precisa da senha de novo. É de propósito, para proteger a área.
5. Se ela esquecer a senha: no painel da Vercel, em Storage → KV → apagar
   as chaves `admin:hash` e `admin:salt`. No próximo acesso ela cria uma
   senha nova. (Os agendamentos não são apagados com isso.)

## O que a Mirian configura na área privada (não no código)

- **Chave Pix**: Configurações → "Chave Pix". Ela só aparece para a
  cliente depois que a reserva é criada; não fica no código da página.
- **Data de início**: Configurações → "Data de início dos atendimentos"
  (padrão 25/01/2027).
- **% do tempo dela**: Configurações (padrão 15%). É o único número que
  ela define para o cálculo do lucro — ela **não** digita custo por
  procedimento.
- **Modo festivo**: Configurações → ligar/desligar. Ligado, só Pix (sinal
  ou integral) e aparece o aviso de cancelamento com menos de 3 horas
  (Código Civil, art. 418) antes da chave Pix.
- **Preços e procedimentos**: Procedimentos → adicionar, editar preço,
  desativar/reativar, marcar se é manutenção.
- **Fotos**: Procedimentos → escolher o procedimento e enviar a foto do
  trabalho dela. Começa sem foto.

## Finanças — como o lucro é calculado (igual ao sistema anterior)

Ela registra as despesas (material, mimos, água/energia/internet, custos
fixos e variáveis). O sistema calcula sozinho, todo mês:

- Os valores de **material**, **mimos** e **água/energia/internet** do mês
  são somados e divididos pelo número de atendimentos do mês.
- O **tempo dela** é a % que ela definiu, aplicada sobre o valor bruto.
- Cada reserva mostra: bruto, material, mimo, água/energia/internet,
  tempo e **líquido**. O lucro nunca é o preço cheio.
- Se o líquido ficar zerado ou negativo, aparece o aviso de reajuste,
  em reais e em %.

## Clientes, fidelidade e aniversários

- Identidade por **nome completo + data de nascimento + telefone** — duas
  clientes com o mesmo primeiro nome não se misturam.
- **Aniversário**: selo rosa "Aniversário" no dia, com mensagem pronta.
- **Manutenção**: chegando (15 a 20 dias) e atrasada (acima de 20 dias,
  selo vermelho "Manutenção em atraso"), com mensagem pronta de WhatsApp.
- **Fidelidade**: fidelizada depois de 3 serviços; a cada **8 manutenções,
  1 manutenção grátis**. Remoções não contam como manutenção.
- O cartão fidelidade aparece para a cliente só no fim, depois que a
  reserva é confirmada.

## Google Agenda — como ligar (autorização da Mirian)

Sem isso, a reserva funciona normalmente, mas não cria evento no Google
Agenda — e a admin mostra "Sem evento na agenda", com botão para tentar
de novo. Para ligar:

1. No Google Cloud Console (conta `studiomrnails7@gmail.com`), criar um
   projeto e uma **conta de serviço** (Service Account) com a API Google
   Calendar ativada; baixar a chave JSON.
2. No Google Agenda dela, compartilhar o calendário com o e-mail da conta
   de serviço (o que termina em `iam.gserviceaccount.com`), com permissão
   de "Fazer alterações nos eventos".
3. Na Vercel, em Settings → Environment Variables, criar:
   - `GOOGLE_SERVICE_ACCOUNT_JSON` = o conteúdo do JSON da chave
     (ou o mesmo JSON em base64);
   - `CALENDAR_ID` = `studiomrnails7@gmail.com`.
4. Fazer um novo deploy (a Vercel redeploya ao salvar a variável).
5. Testar com um agendamento e conferir o evento na agenda dela.

Nenhum segredo do Google vai para o código nem para o GitHub — só para as
variáveis de ambiente da Vercel. Se a conta de serviço não estiver
configurada, o sistema **não quebra**: a reserva é salva e o evento pode
ser criado depois, sem duplicar.

## Segurança / LGPD — o que foi feito e o que a Mirian precisa saber

A Mirian pediu atenção redobrada à proteção de dados, por conta da LGPD.
O que o sistema faz:

1. **Dados pessoais só na área privada.** Nome completo, WhatsApp e data
   de nascimento das clientes, e os dados de pagamento, só aparecem na
   Área da Mirian (`/admin`), com senha. Visitantes da página pública não
   veem lista de clientes, agendamentos de outras pessoas, nem nenhum dado
   pessoal de ninguém. A API pública só devolve serviços, horários livres
   e a data de início — nunca dados de clientes.
2. **Nada sensível no código visível.** Chave Pix, senhas e dados de
   clientes não estão no código do front-end. A chave Pix fica guardada no
   servidor (Vercel KV, alterada só pela Mirian na admin) e só é devolvida
   para a própria cliente depois que a reserva dela já foi criada. A senha
   da Mirian é guardada só como hash (scrypt com salt); ninguém vê a senha
   em texto claro, nem no código nem no banco.
3. **Consentimento da cliente.** Antes de confirmar, a cliente marca que
   autoriza o uso dos dados dela só para o agendamento e para a Mirian
   entrar em contato sobre ele. Sem marcar, o botão de confirmar não
   funciona. O que ela digita e pausa no meio do caminho fica só no
   aparelho dela (localStorage) e é apagado quando a reserva é confirmada.
4. **Validação no servidor.** Preço, horário, data de início e
   disponibilidade são sempre validados no servidor: agendamento
   duplicado é recusado, horário já ocupado é recusado (bloqueio atômico
   no Redis), e preço alterado no navegador é ignorado — vale sempre o
   preço cadastrado pela Mirian no servidor.
5. **Só a Mirian acessa os dados.** A sessão da admin dura 30 minutos e
   sair da aba desloga — ao voltar, precisa da senha de novo. Não há
   acesso de clientes, nem link público, para a área dela.
6. **A Mirian pode apagar quando precisar.** Na Agenda, cada reserva tem
   "Apagar dados" (apaga a reserva de verdade e libera o horário). Em
   Clientes, cada cliente tem "Apagar dados da cliente (LGPD)", que apaga
   todas as reservas dela. "Cancelar" é diferente de "Apagar": cancelar
   só libera o horário e mantém o registro; apagar remove os dados
   pessoais do sistema. Se uma cliente pedir para apagar os dados dela,
   é por ali que a Mirian faz.
7. **O que a Mirian precisa saber:** ela é a responsável pelos dados que
   guarda (nome, telefone, nascimento e pagamentos das clientes). Por isso:
   não compartilhe a senha da admin com ninguém; se esquecer a senha, o
   procedimento de recuperação está na seção "Primeiro acesso"; não anote
   a chave Pix nem senhas em mensagens ou papéis que outras pessoas vejam;
   e apague os dados de uma cliente quando ela pedir, ou de reservas muito
   antigas que não precisa mais guardar. Os dados ficam no Vercel KV, na
   conta da Vercel dela, e no Google Agenda dela (só os eventos que ela
   autorizou a criar) — em nenhum outro lugar.

## O que ainda precisa da Mirian na hora do deploy

- Autorizar a Vercel com a conta do GitHub dela.
- Criar o banco Vercel KV (e o Blob, para as fotos) no painel da Vercel.
- Criar a senha da área privada no primeiro acesso a `/admin`.
- Preencher a chave Pix na admin.
- Confirmar a data exata de início (padrão 25/01/2027) e o % do tempo dela.
- Para o Google Agenda automático: criar a conta de serviço e compartilhar
  o calendário com ela (passos acima).

## Limitações conhecidas

- O bloqueio depende do Vercel KV configurado; sem ele, as reservas não
  persistem.
- O evento do Google Agenda não é apagado automaticamente ao cancelar uma
  reserva pela admin (o horário é liberado na hora; o evento precisa ser
  apagado na agenda, ou será tratado numa próxima versão).
- As fotos dependem do Vercel Blob; sem ele, os procedimentos ficam sem foto.
