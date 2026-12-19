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
- **Dias bloqueados pela Mirian**: na área privada, aba "Dias bloqueados",
  ela marca um dia em que não quer atender — nenhuma cliente consegue
  agendar nesse dia, e ele aparece como indisponível no calendário.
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
- Horários (padrão inicial, editável na área dela — ver abaixo):
  seg a sex 18:30 e 20:00 · sábado 14:00, 16:00, 18:00 e 20:00 ·
  domingo fechado.
- Endereço: Rua Santa Fé, 242S, Centro, Lucas do Rio Verde, CEP 78460-019.
- WhatsApp: (79) 99862-8286.
- Pagamento (a cliente escolhe primeiro): Pix sinal de 50% (sem desconto,
  resto no dia) · Pix integral com 5% de desconto sem cupom (com cupom, o valor do cupom é o final, sem somar os 5%) · cartão de crédito (valor cheio, sem desconto, à
  vista ou parcelado — só aparece com o pagamento automático ligado) ·
  pagar no dia. No modo festivo, só pagamento antecipado (Pix ou cartão).
- **Data de início: 25/01/2027** (padrão). Antes dessa data nenhum dia pode
  ser agendado. A Mirian muda a data em Área da Mirian → Configurações →
  "Data de início dos atendimentos", quando confirmar a data exata.

## Dias e horários de atendimento (editáveis pela Mirian)

Na área dela, aba **Dias e horários**, a Mirian muda sozinha:

- **Sua semana normal**: para cada dia da semana, **Atende / Não atende**
  e os horários daquele dia (adicionar pelo campo de hora, tirar pelo ✕).
  Ao salvar, o texto do topo do site (embaixo da logomarca), o passo 2 e
  o rodapé passam a mostrar os horários novos, e o calendário só oferece
  esses horários. Dias seguidos com os mesmos horários viram um grupo só
  no texto (ex.: "Seg a sex, 18h30 e 20h · Sábado, 14h, 16h, 18h e 20h").
- **Horário especial em um dia específico**: uma data com horários
  próprios (ex.: o dia de folga da escala 5x2, que muda toda semana, com
  o dia inteiro aberto — 08:00, 10:00, 13:00...) ou fechada. Vale só para
  aquele dia e manda mais que a semana normal; apagar o dia especial
  volta para a semana normal.

Detalhes: fica guardado na config do KV (`schedule` /
`scheduleExceptions`, JSON); config antiga sem esses campos usa a semana
padrão de sempre. A validação é no servidor (horário fora da agenda é
recusado, inclusive no agendamento manual; horário de hoje que já passou
não aparece nem reserva). **Dia bloqueado ganha de tudo**: se um dia
especial também estiver bloqueado, nenhuma cliente agenda nele até ela
desbloquear — a tela avisa isso ao salvar.

## Cupons de desconto (aba "Cupons" da área da Mirian)

Na área dela, aba **Cupons**, a Mirian cadastra o cupom que divulgar (por
exemplo, no Instagram): código (ex.: `NATAL10`), desconto em % (1 a 90) e
**onde o cupom se aplica** — todos os procedimentos com a mesma %, só um
procedimento específico, ou todos com % diferente para cada um (0/vazio
num procedimento = cupom não vale para ele; ex.: preço de modelo diferente
por procedimento com um código só). Também período opcional do **dia do atendimento** (de/até — ex.: 24/12 a 25/12 só
vale para quem agendar para a véspera ou o dia de Natal), limite de usos
opcional (vazio = ilimitado), descrição opcional e ativo/desativado. Na
lista ela vê quantas vezes cada cupom já foi usado e pode editar, desativar
e apagar.

Na página da cliente, junto aos dados dela (nome, WhatsApp, nascimento),
há o campo **Cupom de desconto** com o botão **Aplicar**: o código é
conferido no servidor (`validate-coupon`, código exato, maiúsculas ou
minúsculas) e, se valer, o desconto entra sozinho em todos os valores
(resumo e detalhe do pagamento mostram valor original, desconto do cupom e
valor final). Código digitado mas inválido/não aplicado **trava a
confirmação** com explicação — a cliente corrige ou apaga o campo, nunca
paga o valor cheio achando que o desconto entrou. Trocar o dia **ou o procedimento** do agendamento confere o cupom de novo
(a % pode mudar, ou o cupom pode não valer para o novo procedimento —
nesse caso a confirmação trava com explicação).

Ordem dos descontos (decisão da Mirian, 2026-12-17): **com cupom, o valor
com cupom é o valor final** — o Pix integral paga esse valor exato, sem
somar os 5% (modelo de R$ 90 paga R$ 90). **Sem cupom**, o Pix integral
mantém os 5% de desconto de sempre. Sinal é 50% do valor com cupom,
cartão e pagar no dia são o valor com cupom. Reservas já feitas/pagas
antes da mudança não são alteradas. Na reserva, `preco` é o valor final com cupom (é ele que Pix
Mercado Pago, link InfinitePay, webhooks, dashboard e finanças usam) e
ficam guardados `valorOriginal`, `descontoCupom`, `cupomCodigo` e
`cupomPercentual`: o selo "Cupom NATAL10 (-10%)" aparece em Agendamentos,
Agenda e dashboard, a aba Clientes mostra "Veio pelo cupom" e Finanças
mostra o desconto dado (bruto já com cupom). Assim ela sabe que a cliente
veio daquela promoção.

Detalhes: cupons ficam na config do KV (`coupons`, JSON) e o contador de
usos numa chave própria (`coupon:uses:<id>`, incremento atômico — o limite
nunca passa, mesmo com duas clientes ao mesmo tempo). O uso só conta
quando a reserva é criada; **cancelar ou apagar a reserva devolve o uso**
(sem devolver duas vezes). A lista de cupons nunca vai para a página
pública. O agendamento manual da Mirian também aceita cupom.

## Pacotes mensais + Esmaltação em Gel — Pé (2026-12-17)

Procedimento novo **Esmaltação em Gel — Pé** (R$ 60, mesmo preço da mão):
entra na lista já salva por migração em `listServices()` copiando o preço
atual da esmaltação da mão, sem mexer em edições dela; se já existir um
procedimento com esse nome (mesmo desativado), não duplica nem reativa.
Foto do procedimento e cupom por procedimento incluem o pé normalmente.

Na página da cliente, o passo 1 tem a escolha **Agendamento avulso** ou
**Pacotes mensais**. São 10 pacotes padrão (a Mirian edita tudo na aba
Pacotes mensais — ver editor completo abaixo):

| Pacote | Conteúdo | De | Por |
|---|---|---|---|
| Alongamento + Nail Art | aplicação + 2 manutenções com nail art | R$ 450 | R$ 399 |
| Alongamento Simples | aplicação + 2 manutenções simples | R$ 380 | R$ 339 |
| Blindagem | 2 sessões | R$ 160 | R$ 144 |
| Esmaltação em Gel (mão) | 2 sessões | R$ 120 | R$ 108 |
| Esmaltação Mão + Pé | 2 visitas mão+pé | R$ 240 | R$ 216 |
| Blindagem + Pé | 2 visitas mão+pé | R$ 280 | R$ 252 |
| Alongamento + Nail Art + Pé | aplicação + 2 manutenções com pé nas visitas de manutenção | R$ 570 | R$ 513 |
| Alongamento Simples + Pé | aplicação + 2 manutenções com pé nas visitas de manutenção | R$ 500 | R$ 450 |
| Manutenção + Nail Art + Pé | 2 manutenções com nail art + 2 pés | R$ 400 | R$ 360 |
| Manutenção Simples + Pé | 2 manutenções simples + 2 pés | R$ 360 | R$ 324 |

Regras (texto na página): a cliente agenda **dia e horário de todas as
visitas na compra** — número de dias = número de visitas do pacote
(ex.: aplicação + 2 manutenções com pé = 3 visitas, 3 dias), passo a
passo "visita 1 de 3, 2 de 3, 3 de 3" acima do calendário: ela escolhe
dia e horário da visita 1 e toca em **"Confirmar visita 1 de 3"**, aí o
site passa para a visita 2, e assim por diante, com barra de progresso
abaixo dos horários. Dá para **voltar e trocar uma visita anterior**
antes de pagar (tocando na visita ou em Voltar; trocar dia/horário pede
confirmar de novo). Só com todas as visitas confirmadas a compra segue
para dados e pagamento, na mesma compra. Espaçamento mínimo entre sessões vem da definição do pacote
(padrão: 10 dias com alongamento/manutenção, ideal 15–20, e 7 dias nos
demais; editável por pacote); validade padrão de 40 dias da primeira
sessão, cobrindo a última sessão agendada; pessoal e
intransferível; falta sem aviso conta sessão usada; imprevisto, falar com
a Mirian para ver a troca de dia/horário. Pagamento **só adiantado, Pix
integral ou cartão de crédito** (sem sinal, sem pagar no dia, sem cupom e
sem os 5% extras do Pix — o preço do pacote já é o final). Débito online
não é oferecido (não existe no checkout atual).

Visita **mão+pé** tem dois procedimentos na mesma visita e dura 3h30
(`duracaoMin: 210`, "cerca de 3h30 a 4h"): só começa onde cabe inteira
nos horários do dia (fim até o fechamento, último horário + 2h) e bloqueia
todos os horários sobrepostos — dia de semana às 18:30 bloqueia 18:30 e
20:00 e termina 22:00; sábado 14:00/16:00/18:00 cabem, 20:00 não. A
reserva guarda `servicoIds`, `duracaoMin`, `fim` e `slotsBloqueados`;
cancelar/apagar/remarcar libera/bloqueia todos. O evento do Google Agenda
usa a duração real. Agendamento avulso não muda.

Créditos: cada sessão agendada consome o crédito do(s) procedimento(s)
(contadores atômicos `package:used:<pacote>:<procedimento>`). Cancelar ou
apagar uma sessão devolve o crédito uma vez só, para remarcar dentro da
validade: ao agendar avulso com nome + WhatsApp + nascimento exatos da
compra, o site oferece **"Usar meu pacote"** (nada a pagar, sem cupom).
Pacote não pago, vencido, esgotado, cancelado, identidade ou procedimento
diferente não usa crédito — tudo conferido no servidor.

Área da Mirian, aba **Pacotes mensais**: pacotes vendidos agrupados por
cliente (selo "Pacote mensal — já pago/aguardando pagamento", próxima
sessão, sessões com datas/status, restantes por procedimento, validade),
marcar pago/não pago, ajustar restantes, cancelar pacote e cadastrar
pacote vendido pessoalmente (créditos livres).

**Editor completo de pacotes (2026-12-18)** — autonomia total da Mirian
sobre os pacotes à venda, na mesma aba: editar **nome, categoria,
descrição curta, composição das visitas** (linhas com rótulo,
quantidade de visitas e procedimento(s) de cada visita, incluindo
mão+pé; adicionar/remover/reordenar linhas), **valor anterior (de),
valor atual**, validade em dias, dias mínimos entre sessões e
ativo/desativado; **adicionar pacote novo, duplicar** (a cópia nasce
desativada) e **remover** da venda. Botão para preencher o "de" com a
soma das sessões avulsas e prévia das linhas do cartão. Definições
completas ficam na config `packages` como `{versao:2, definicoes:[...]}`
(remover um padrão não ressuscita; lista vazia = nenhum pacote à
venda); o formato antigo (só `{id, preco, precoDe, ativo}` sobre os 10
padrão) continua sendo lido e migra na primeira edição. Validação no
servidor (`validarDefinicaoPacoteInput`): nome, de ≥ atual > 0,
composição com procedimentos existentes, quantidades e limites; o
preço da compra é sempre o da definição salva, nunca o do navegador.
Pacote com procedimento desativado sai da vitrine até ela ajustar.
Quem já comprou mantém o **snapshot** da compra (nome, descrição,
preços, sessões e composição), mesmo se a definição for editada ou
removida. Progresso salvo no celular da cliente é reconciliado com a
definição atual (pacote removido limpa a escolha).

**Cartão do pacote na cliente**: nome, descrição curta, uma linha por
procedimento gerada automaticamente da composição (ex.: "2 manutenções
+ nail art (mão)" / "2 esmaltações em gel (pé)"), **de em vermelho
riscado**, **valor atual verde em destaque** e **faixa verde de
economia** ("Horário garantido · economiza R$ X") dentro do cartão —
bege/oliva/dourado no restante. Em
Dashboard, Agenda, Agendamentos, Clientes e Finanças toda sessão de
pacote mostra o selo **"💛 Pacote mensal — já pago · sessão x de y"**,
procedimentos, duração mão+pé e o valor total do pacote — para ela nunca
cobrar de novo. Botão **Trocar dia/hora** em Agendamentos remarca
mantendo pagamento/crédito (validade acompanha se passar dela). No
agendamento manual há "Usar crédito do pacote mensal da cliente".

Finanças/dashboard: a receita entra **uma vez**, na reserva da compra
(valor do pacote quando pago); sessões de crédito têm preço 0 e não
contam de novo (a economia do pacote aparece separada). Fidelidade: cada
sessão de pacote conta como agendamento finalizado, igual ao avulso.
Modo festivo, dias bloqueados, horários editáveis, Google Agenda e push
valem para as sessões do pacote como para qualquer reserva.

Foto do procedimento continua **grande, largura total do cartão, acima do
nome** (como está no site hoje) — a miniatura ao lado do nome foi só um
exemplo, não foi publicada, e o código local foi revertido para o formato
atual. Service worker em `mirian-ramos-v13` (editor de pacotes + cartão novo).


## Bloquear um dia em que ela não vai atender

1. Abrir `/admin` e entrar com a senha.
2. Aba **Dias bloqueados**.
3. Escolher o dia no calendário e clicar em **Bloquear este dia**.
4. O dia aparece na lista de dias bloqueados — e no calendário da cliente
   ele fica indisponível, sem nenhum horário para escolher.
5. Para liberar o dia de novo, clicar em **Desbloquear** ao lado dele na
   lista.

Detalhes importantes:

- Só a Mirian vê essa aba — as clientes só veem o dia indisponível, sem
  saber o motivo.
- Bloquear um dia só impede **novas** reservas. Se já houver um
  agendamento nesse dia, ele continua valendo: para desmarcar, cancele o
  agendamento na aba **Agenda**.
- Uma tentativa de reserva num dia bloqueado é recusada no servidor,
  mesmo que alguém tente agendar sem passar pelo calendário da página.
- Não dá para bloquear um dia que já passou.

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
- **Dias bloqueados**: aba "Dias bloqueados" → escolher o dia e clicar
  em "Bloquear este dia". Ninguém agenda nesse dia; para liberar, clicar
  em "Desbloquear" na lista.
- **Fotos**: Procedimentos → escolher o procedimento e enviar a foto do
  trabalho dela. Começa sem foto.
- **Pix dentro do site (Mercado Pago)**: Configurações → "Pix dentro do
  site (Mercado Pago)" → colar o access token de produção (começa com
  `APP_USR-`, em Suas integrações → Credenciais de produção no Mercado
  Pago) e salvar. Ver seção própria abaixo.
- **Pagamento automático (InfinitePay)**: Configurações → "Pagamento
  automático (InfinitePay)" → colar a InfiniteTag (sem o $) e a chave de
  API (começa com `inchk_`) e salvar. Ver seção própria abaixo.

## Dashboard — tela inicial da área da Mirian

Ao entrar na área dela, a primeira tela é o **Dashboard**: saudação com a
data de hoje, cartões com total de clientes, agendamentos de hoje,
faturamento de hoje e faturamento do mês, gráfico do faturamento dos
últimos 6 meses e a agenda de hoje com o selo de pagamento de cada
cliente (Pago / Sinal pago / Pagar no dia / Pendente).

**Faturamento** aqui é o que já foi **recebido de verdade**, pelo estado
do pagamento de cada reserva: sinal pago conta o valor do sinal, integral
pago conta o valor com os 5% de desconto, cartão pago conta o preço
cheio, pagar no dia só conta depois de
pago, e reserva não paga ou cancelada conta zero. O valor entra no dia e
no mês do atendimento, igual à aba Finanças (o "bruto" de lá continua
sendo o valor cheio agendado — são números diferentes de propósito).

## Pix dentro do site — Mercado Pago (QR Code dinâmico)

Decisão da Mirian (2026-12-13): o Pix funciona igual aos outros sites —
**QR Code dinâmico + copia e cola dentro do próprio site**, timer de
validade contando e confirmação automática em tempo real, sem
redirecionar para checkout e sem a cliente preencher nome, telefone e
e-mail de novo. O **cartão de crédito continua na InfinitePay** (seção
abaixo).

Com o access token do Mercado Pago salvo em Configurações → "Pix dentro
do site (Mercado Pago)", a cliente que escolhe Pix (sinal de 50% ou
integral, inclusive no modo festivo) toca em **"Confirmar e pagar"** e
cai na tela **"Pague com Pix"**: valor, QR Code, código copia e cola com
botão de copiar e timer contando a validade (30 minutos). Ela paga no
aplicativo do banco e a tela vira **"Pagamento confirmado! 🎉"** sozinha
— sem enviar comprovante e sem mandar mensagem no WhatsApp para
confirmar (fica só um botão discreto e opcional de contato depois de
pago). Se o código expirar sem pagamento, o botão **"Gerar novo
código"** cria outro QR para a mesma reserva. A Mirian recebe a
notificação "Pagamento confirmado" e a reserva aparece paga no
dashboard e nos agendamentos, sem marcar nada na mão.

Como funciona por dentro (documentação oficial:
https://www.mercadopago.com.br/developers/pt/docs/checkout-api/integration-configuration/integrate-with-pix):

1. O servidor cria a cobrança (`POST https://api.mercadopago.com/v1/payments`,
   `payment_method_id: "pix"`, `X-Idempotency-Key`) com o valor exato a
   pagar agora — sinal = 50% do preço cheio, sem desconto; integral =
   preço já com os 5% de desconto — `external_reference` = id da reserva,
   `notification_url` = `/api/mercadopago-webhook` e validade de
   30 minutos (`date_of_expiration`). A resposta traz
   `point_of_interaction.transaction_data.qr_code` (copia e cola) e
   `qr_code_base64` (imagem do QR Code).
2. A cliente **não informa e-mail nem CPF**: o pagador usa o e-mail do
   studio (campo opcional nas Configurações; sem ele, um endereço neutro
   do domínio do site) e o nome que ela já preencheu no agendamento.
3. Confirmação: o Mercado Pago avisa pelo webhook e a tela do QR Code
   pergunta ao servidor a cada 2 segundos. Nos dois caminhos, o servidor
   **busca o pagamento direto na API** (`GET /v1/payments/{id}`) e só
   marca pago se `status` for `approved`, o `external_reference` for o
   id da reserva e o valor bater — aviso falso não marca nada, e aviso
   repetido é idempotente.

Segurança do token: o access token fica guardado só no servidor (Vercel
KV), nunca no código e nunca volta para navegador nenhum — a página
pública só recebe `pixQrAtivo` (sim/não) e nas Configurações ele só
aparece como "token salvo ••••". Salvar com o campo vazio mantém o token
guardado; "Remover o token salvo" desliga o Pix dentro do site. O botão
**"Testar conexão"** pergunta ao Mercado Pago quem é a dona do token
(`GET /users/me`, sem criar cobrança) e mostra apelido e e-mail
mascarado da conta. Se a geração do QR Code falhar, o último erro fica
guardado e aparece nas Configurações (sem o token).

Pré-requisito na conta dela: chaves Pix cadastradas no Mercado Pago.

**Fallbacks**: sem token salvo, o Pix volta para o checkout da
InfinitePay; se a geração do QR Code falhar com o token salvo, cai para
o link da InfinitePay (se configurado) e, por último, para a chave Pix
+ comprovante no WhatsApp. A reserva nunca se perde e o "pagar no dia"
nunca muda. Observação: o Pix pelo Mercado Pago tem a taxa da conta
dela no Mercado Pago (no InfinitePay o Pix era taxa zero) — é o preço
de pagar dentro do site, sem redirect.

## Pagamento automático — InfinitePay Checkout Integrado

Com a InfiniteTag e a chave de API salvas em Configurações, aparece
também a opção **Cartão de crédito** entre as formas de pagamento (valor
cheio, sem o desconto de 5% do Pix; a cliente escolhe à vista ou
parcelado na página da InfinitePay — débito não é oferecido online). Sem
a integração configurada, a opção cartão nem aparece para a cliente e o
servidor recusa esse pagamento. A cliente que
escolhe Pix (sinal de 50% ou integral) **não vê mais a chave Pix nem
precisa enviar comprovante**: com o Mercado Pago configurado, ela paga
pelo QR Code dentro do site (seção acima); sem ele, ao confirmar o
agendamento ela vai para a página segura de pagamento da InfinitePay,
paga no Pix ou no cartão de crédito, e volta para o site, que mostra a
tela de espera e confirma o pagamento sozinho. A Mirian recebe uma notificação "Pagamento confirmado"
no celular e a reserva já aparece como paga no dashboard e nos
agendamentos. Isso acaba com o risco de comprovante falso.

Como funciona por dentro (documentação oficial:
https://www.infinitepay.io/checkout-documentacao):

1. O servidor cria o link de pagamento
   (`POST https://api.checkout.infinitepay.io/links`) com o valor exato a
   pagar agora — sinal = 50% do preço cheio, sem desconto; integral =
   preço já com os 5% de desconto; cartão = preço cheio, sem desconto.
   **Nenhum desconto extra** é aplicado
   na InfinitePay. O link aceita um pagamento só (`single_payment`).
2. A InfinitePay avisa o site pelo webhook
   (`/api/infinitepay-webhook`) quando o pagamento é aprovado. Como o
   webhook não tem assinatura, o site **confere direto com a InfinitePay**
   (`payment_check`) antes de marcar a reserva como paga — aviso falso
   não marca nada.
3. Na página da cliente, com método pré-pago selecionado, o botão final
   diz **"Confirmar e pagar"** e leva direto ao checkout seguro da
   InfinitePay, sem tela intermediária. Se a cliente voltar ao site
   antes do aviso chegar, a tela de espera pergunta ao servidor (2 em
   2 segundos no começo, depois mais devagar) e confirma do mesmo
   jeito. Na área da Mirian, dashboard e agendamentos se atualizam
   sozinhos a cada 30 segundos — ela nunca marca pago na mão para
   pagamento feito pelo checkout.

**Segurança dos dados do cartão:** número, validade e CVV do cartão
**nunca** passam pelo site da Mirian — não existe campo de cartão em
nenhuma tela, nem da cliente nem da admin. A cliente digita os dados do
cartão só na página hospedada e segura da InfinitePay. O sistema da
Mirian recebe apenas os metadados da confirmação (pago, valor, parcelas
e forma de captura) e guarda só isso na reserva.

Segurança da chave: a chave de API fica guardada só no servidor (Vercel
KV), nunca no código e nunca volta para navegador nenhum — na tela de
Configurações ela só aparece como "chave salva ••••". Salvar com o campo
da chave vazio mantém a chave guardada; o botão "Remover a chave salva"
desliga o pagamento automático.

**Sem a InfiniteTag/chave salvas — ou se a criação do link falhar — nada
quebra**: o site volta sozinho para o fluxo de sempre (chave Pix +
comprovante no WhatsApp). O "pagar no dia" nunca muda.

Diagnóstico (2026-12-13): se a criação do link falhar, o servidor tenta
de novo simplificando o pedido (só a chave, depois só a InfiniteTag) e,
se mesmo assim não der, guarda o último erro (status + mensagem da
InfinitePay, sem a chave) e mostra em Configurações → "Pagamento
automático (InfinitePay)" → "Último erro ao criar link de pagamento".
O botão **Testar conexão** nessa mesma seção cria um link real de
R$ 1,00 (sem agendamento e sem precisar pagar) e mostra na hora se a
InfiniteTag e a chave estão certas. Causas mais comuns de recusa segundo
a documentação oficial: chave e InfiniteTag de contas diferentes (403)
e Checkout Integrado não habilitado na conta da InfiniteTag
(`external_checkout_not_enabled`).

Para ligar (uma vez só):

1. No app InfinitePay: Vendas → Checkout → Configurações → ligar
   **Habilitar Checkout Integrado** e criar uma API Key (ela aparece uma
   vez só — guardar com cuidado, nunca mandar no chat).
2. Na área da Mirian: Configurações → "Pagamento automático
   (InfinitePay)" → colar a InfiniteTag (sem o $) e a chave → salvar.
3. Testar com um agendamento de verdade de valor baixo: a InfinitePay não
   tem ambiente de testes, então o teste é uma compra real (mínimo
   R$ 1,00), que pode ser estornada depois pelo app.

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

## App instalável e notificações push (novo agendamento avisa no celular)

O site é um PWA: a Mirian instala na tela inicial do iPhone (Safari >
Compartilhar > Adicionar à Tela de Início) e ele abre como app, com a
logomarca dourada sobre o bege. Quando uma cliente agenda (no site ou
pela admin), a Mirian recebe um pop-up com som no celular, mesmo com o
site fechado — a notificação leva só nome, procedimento, dia, horário e
pagamento (nunca telefone nem data de nascimento da cliente).

Arquivos: `public/manifest.json`, `public/sw.js` (service worker),
`public/icons/icon-192.png`, `icon-512.png` e `apple-touch-icon.png`
(gerados a partir da logomarca), `api/push.js` (inscrição, teste e chave
pública), e a seção "Notificações no celular" em Configurações
(`/admin`), com os botões Ativar / Enviar notificação de teste /
Desativar e o status. As inscrições ficam no KV (`push:subs`); uma
inscrição expirada (410/404) é removida sozinha. O envio é melhor
esforço, com limite de 2,5 s: um agendamento nunca falha porque o push
falhou.

### Antes de funcionar: chaves VAPID (uma vez, na Vercel)

1. Gerar um par de chaves (no computador de quem faz o deploy, nunca no
   código nem no GitHub):
   `node -e "console.log(require('web-push').generateVAPIDKeys())"`
2. Na Vercel, projeto agendamento-mirian-ramos > Settings > Environment
   Variables (Production e Preview), criar:
   - `VAPID_PUBLIC_KEY` = a chave pública gerada
   - `VAPID_PRIVATE_KEY` = a chave privada gerada (secreta, como senha)
   - `VAPID_SUBJECT` = `mailto:studiomrnails7@gmail.com`
3. Redeploy. Sem essas variáveis, a admin mostra "Notificações ainda não
   configuradas" e tudo o resto continua funcionando.

### Como a Mirian testa no iPhone

1. No Safari, abra https://agendamento-mirian-ramos.vercel.app/ >
   Compartilhar > Adicionar à Tela de Início.
2. Abra o site pelo ícone novo na tela inicial, entre em `/admin` com a
   senha > Configurações > Notificações no celular.
3. Toque em "Ativar notificações no celular" e em Permitir quando o
   iPhone perguntar. O status passa a "Notificações ativadas".
4. Toque em "Enviar notificação de teste" — o pop-up tem que aparecer.
5. Faça um agendamento de teste no site (depois cancele na admin): o
   pop-up chega com nome, procedimento, dia e horário. Tocar nele abre
   a área da Mirian.

Limitação: no iPhone o push só funciona no site instalado na tela
inicial pelo Safari (iOS 16.4 ou mais novo) e com as notificações
permitidas. Abrindo o site só no Safari, sem instalar, o botão mostra
essa explicação. No Android, funciona no Chrome instalado da mesma forma.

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
