# Reservas de Material

Site de reservas de material com backoffice, contas, códigos QR e base de dados no Supabase.

## O que faz

**Contas**
- Só um administrador cria contas; não há registo livre.
- Dois tipos: **Administrador** (backoffice) e **Utilizador** (pede material).

**Site**
- Catálogo de material, visível sem conta.
- Para pedir material é preciso entrar.
- **Quantidades no catálogo**: depois de adicionar, o cartão mostra − e +, e o número
  pode ser escrito. No telemóvel a navegação fica numa barra em baixo.
- **Abas por tipo**: Cozinha, Jogos, Acampamento, Oficina e Comida (e Outros, se houver
  material noutros grupos). Cada aba apanha os grupos cujo nome contém essa palavra. A
  procura percorre todas as abas e a mesma reserva junta material de todas.
- **Garrafeira**: página à parte, mais formal, para bebidas alcoólicas. Só aparece no menu
  a quem tem permissão (dada em **Backoffice → Contas**) e aos administradores. A base de
  dados esconde este material a todos os outros e não os deixa pedi-lo. O material entra
  na garrafeira quando é posto no grupo *Garrafeira*, que não pode mudar de nome.
- **Reservas em conjunto**: junta-se material do catálogo (ou da página de cada
  material), dá-se um nome à reserva, escolhem-se as datas de início e fim e envia-se.
- **Os meus pedidos**: cada pessoa vê só os seus e o estado de cada um.
- **A minha conta**: mudar a palavra-passe e sair.

**Backoffice (`#/admin`)**
- Reservas: cada pedido abre numa página com todo o material, quantidades e locais.
  Ao aprovar marcam-se a **data de entrega** e a **data de devolução**; depois
  regista-se a entrega e a devolução da reserva inteira. Ao devolver indica-se o que
  ficou perdido ou foi consumido (comida, por exemplo), que sai do inventário. Também se pode recusar ou cancelar.
- Material: adicionar, editar, apagar, fotografia e quantidade. A categoria e o local
  escolhem-se de listas guardadas (e podem criar-se na hora).
- Categorias e locais (botão na página Material): criar, mudar o nome e apagar. As
  categorias têm dois níveis, grupo › categoria (*Material de cozinha › Talheres*), e
  o catálogo filtra por ambos. Os locais formam uma árvore, por exemplo *Armazém › Estante 2 › Prateleira B*, e podem
  mover-se de um sítio para outro.
- Códigos QR: imprimir etiquetas ou descarregar PNG. Ler o QR com a câmara do
  telemóvel abre a página do material; um administrador com sessão iniciada vê aí
  as reservas em aberto e regista a entrega ou devolução.
- Contas: criar, desativar, reativar, definir uma nova palavra-passe e dar ou tirar
  acesso à garrafeira.

## Instalação

### 1. Base de dados
Em <https://supabase.com>, crie um projeto. No **SQL Editor**, corra estes oito
ficheiros, **por esta ordem** e uma única vez cada:

1. [`supabase/migrations/20261205000000_inicial.sql`](supabase/migrations/20261205000000_inicial.sql)
2. [`supabase/migrations/20261205120000_contas.sql`](supabase/migrations/20261205120000_contas.sql)
3. [`supabase/migrations/20261205180000_conjuntos.sql`](supabase/migrations/20261205180000_conjuntos.sql)
4. [`supabase/migrations/20261205200000_datas_entrega.sql`](supabase/migrations/20261205200000_datas_entrega.sql)
5. [`supabase/migrations/20261205220000_categorias_locais.sql`](supabase/migrations/20261205220000_categorias_locais.sql)
6. [`supabase/migrations/20261205230000_grupos_categorias.sql`](supabase/migrations/20261205230000_grupos_categorias.sql)
7. [`supabase/migrations/20261209100000_perdas.sql`](supabase/migrations/20261209100000_perdas.sql)
8. [`supabase/migrations/20261219100000_garrafeira.sql`](supabase/migrations/20261219100000_garrafeira.sql)

### 2. Função que cria as contas
Criar contas exige a chave secreta do projeto, que nunca pode estar no site. Por
isso é feito por uma função que corre no Supabase.

1. **Edge Functions → Deploy a new function → Via Editor**.
2. Dê-lhe o nome `contas` (exatamente assim).
3. Substitua o código pelo de
   [`supabase/functions/contas/index.ts`](supabase/functions/contas/index.ts).
4. **Deploy function**.

Deixe a verificação de JWT ligada (é o valor por omissão). Não é preciso configurar
chaves: o Supabase entrega-as à função.

Em alternativa, pela linha de comandos:

```bash
npx supabase login
```

```bash
npx supabase functions deploy contas --project-ref O_ID_DO_PROJETO
```

### 3. A primeira conta de administrador
Só a primeira se cria à mão; as seguintes criam-se no backoffice.

1. Em **Authentication → Users → Add user**, indique email e palavra-passe e marque
   a confirmação automática do email.
2. No **SQL Editor**, com esse email:

   ```sql
   select public.criar_admin('o-seu-email@exemplo.pt', 'O seu nome');
   ```

3. Recomendado: em **Authentication → Sign In / Providers**, desligue o registo de
   novos utilizadores. (Mesmo ligado, quem não tem conta criada pelo administrador
   não consegue pedir nem ver nada.)

### 4. Ligar o site
Precisa do Node.js 22 ou mais recente.

```bash
npm install
```

```bash
cp .env.example .env
```

Preencha em `.env` o URL do projeto e a chave pública (**Project Settings → API**).
Nunca use a chave `service_role`/`secret`.

```bash
npm run dev
```

Entre com a conta de administrador e crie as restantes em **Backoffice → Contas**.

### 5. Publicar
Defina `VITE_SITE_URL` no `.env` com o endereço final e corra:

```bash
npm run build
```

A pasta `dist/` é um site estático: serve em Netlify, Vercel, Cloudflare Pages,
GitHub Pages ou qualquer alojamento. No serviço de alojamento, defina as mesmas
três variáveis se for ele a fazer o build.

**Imprima as etiquetas QR só depois de publicar** — o endereço fica gravado no código.

## Regras das reservas

- Estados: pendente → aprovada → entregue → devolvida (ou recusada / cancelada).
- Uma reserva é aprovada, entregue e devolvida como um todo. Se faltar stock de um
  dos materiais, não é aprovada (não há aprovações nem devoluções parciais).
- Só as reservas **aprovadas** e **entregues** ocupam stock. A base de dados não
  deixa aprovar nem entregar acima das unidades existentes.
- O stock fica ocupado da data de entrega à data de devolução marcadas na aprovação.
- Uma entrega em atraso continua a ocupar stock até ser registada a devolução.
- Pedidos: máximo de 90 dias, até um ano de antecedência, 50 materiais por reserva e
  10 reservas pendentes por conta.

## O que não inclui

- Envio de emails (dados de acesso, aprovação, lembretes). O administrador entrega
  a palavra-passe à pessoa, e esta consulta o estado em "Os meus pedidos".
- Recuperação de palavra-passe pelo próprio: o administrador define uma nova.
- Apagar contas pelo backoffice (podem ser desativadas).

## Testes

```bash
npm run test:db
```

Corre o esquema SQL num Postgres local em memória, com uma imitação mínima do
Supabase (`tests/supabase-stub.sql`).
