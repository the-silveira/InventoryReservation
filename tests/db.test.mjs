// Testa o esquema SQL num Postgres local em memória (PGlite).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const ADMIN = '00000000-0000-0000-0000-00000000000a'
// Utilizador no Auth mas sem perfil (ex.: registo feito à margem do backoffice).
const OTHER = '00000000-0000-0000-0000-00000000000b'
const USER = '00000000-0000-0000-0000-00000000000c'
const USER2 = '00000000-0000-0000-0000-00000000000d'

const db = new PGlite()
await db.exec(await readFile(new URL('./supabase-stub.sql', import.meta.url), 'utf8'))
const dir = new URL('../supabase/migrations/', import.meta.url)
const [inicial, ...seguintes] = (await readdir(dir)).sort()
const migrate = async (file) => db.exec(await readFile(new URL(file, dir), 'utf8'))

await migrate(inicial)
await db.exec(`
  insert into auth.users values
    ('${ADMIN}', 'admin@example.test'), ('${OTHER}', 'x@example.test'),
    ('${USER}', 'ana@example.test'), ('${USER2}', 'rui@example.test');
  insert into public.admins (user_id) values ('${ADMIN}');
`)
// Um admin criado antes das contas tem de continuar a sê-lo.
for (const file of seguintes) {
  if (file.includes('conjuntos')) {
    // Um pedido feito antes dos conjuntos não se pode perder.
    await db.exec(`
      insert into public.materials (code, name, total_quantity, active)
      values ('ANTIGO', 'Material antigo', 2, false);
      insert into public.reservations
        (material_id, quantity, requester_name, requester_email, start_date, end_date)
      select id, 2, 'Antiga', 'a@example.test', public.today() + 200, public.today() + 200
      from public.materials where code = 'ANTIGO';
    `)
  }
  if (file.includes('datas_entrega')) {
    // Uma reserva já aprovada tem de ficar com datas de entrega e devolução.
    await db.exec(`
      insert into public.reservations
        (name, requester_name, requester_email, start_date, end_date)
      values ('Aprovada antiga', 'Antiga', 'a@example.test', public.today() + 300, public.today() + 301);
      update public.reservations set status = 'approved' where name = 'Aprovada antiga';
    `)
  }
  if (file.includes('categorias_locais')) {
    // Texto escrito à mão, com repetidos em maiúsculas e espaços.
    await db.exec(`
      update public.materials set category = 'Antiguidades', location = 'Cave' where code = 'ANTIGO';
      insert into public.materials (code, name, category, location, active)
      values ('ANTIGO2', 'Outro antigo', ' antiguidades ', 'cave ', false);
    `)
  }
  if (file.includes('grupos_categorias')) {
    await db.exec(`
      insert into public.categories (name) values ('Talheres');
      insert into public.materials (code, name, active, category_id)
      select 'FACAS', 'Facas', false, id from public.categories where name = 'Talheres';
    `)
  }
  await migrate(file)
}

/** Corre uma query com o papel e utilizador indicados, como a API faria. */
async function as(role, userId, sql, params = []) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? ''])
  await db.exec(`set role ${role}`)
  try {
    return (await db.query(sql, params)).rows
  } finally {
    await db.exec('reset role')
  }
}
const anon = (sql, params) => as('anon', null, sql, params)
const admin = (sql, params) => as('authenticated', ADMIN, sql, params)
const other = (sql, params) => as('authenticated', OTHER, sql, params)
const user = (sql, params) => as('authenticated', USER, sql, params)
const user2 = (sql, params) => as('authenticated', USER2, sql, params)

const criarPerfil = (as_, id, name, role = 'user') =>
  as_(`select admin_create_profile($1, $2, '910000000', $3)`, [id, name, role])
await criarPerfil(admin, USER, 'Ana')
await criarPerfil(admin, USER2, 'Rui')

const day = async (offset) =>
  (await db.query(`select (public.today() + $1::int)::text as d`, [offset])).rows[0].d

const [material] = await admin(
  `insert into materials (name, total_quantity) values ('Projetor', 3) returning id, code`,
)
const [hidden] = await admin(
  `insert into materials (name, active) values ('Escondido', false) returning id, code`,
)

/** items: pares [id do material, quantidade]. */
const requestSet = (items, from, to, who = user, name = 'Teste') =>
  who(`select create_reservation($1, $2, $3, '', $4::text::jsonb) as id`, [
    name,
    from,
    to,
    JSON.stringify(items.map(([material_id, quantity]) => ({ material_id, quantity }))),
  ]).then((rows) => rows[0].id)

const request = (qty, from, to, who = user, id = material.id) =>
  requestSet([[id, qty]], from, to, who)

const setStatus = (id, status) =>
  admin(`update reservations set status = $2 where id = $1`, [id, status])

const available = async (from, to) =>
  (await anon(`select get_availability($1, $2, $3) as n`, [material.id, from, to]))[0].n

test('os códigos são gerados em sequência', () => {
  assert.equal(material.code, 'MAT-0001')
  assert.equal(hidden.code, 'MAT-0002')
})

test('o público só vê material ativo e não vê reservas nem contas', async () => {
  const rows = await anon('select code from materials')
  assert.deepEqual(rows.map((r) => r.code), ['MAT-0001'])
  await assert.rejects(anon('select * from reservations'), /permission denied/)
  await assert.rejects(anon('select * from profiles'), /permission denied/)
  await assert.rejects(anon('select next_material_code()'), /permission denied/)
  await assert.rejects(anon(`select reserved_peak($1, current_date, current_date)`, [material.id]), /permission denied/)
})

test('quem não é admin não escreve', async () => {
  await assert.rejects(anon(`insert into materials (name) values ('x')`), /permission denied/)
  await assert.rejects(other(`insert into materials (name) values ('x')`), /row-level security/)
  await other(`update materials set name = 'mudado'`)
  const [m] = await admin('select name from materials where id = $1', [material.id])
  assert.equal(m.name, 'Projetor')
  assert.deepEqual(await other('select * from reservations'), [])
})

test('validações do pedido', async () => {
  const d1 = await day(1)
  await assert.rejects(request(1, await day(-1), d1), /já passou/)
  await assert.rejects(request(1, d1, await day(0)), /Intervalo/)
  await assert.rejects(request(0, d1, d1), /Quantidade/)
  await assert.rejects(request(4, d1, d1), /unidades suficientes/)
  await assert.rejects(request(1, d1, await day(200)), /90 dias/)
  await assert.rejects(request(1, d1, d1, user, hidden.id), /já não está disponível/)
  await assert.rejects(requestSet([], d1, d1), /pelo menos um material/)
  await assert.rejects(requestSet([[material.id, 1], [material.id, 1]], d1, d1), /duas vezes/)
  await assert.rejects(requestSet([[material.id, 1]], d1, d1, user, ' '), /nome/)
})

test('só as aprovadas ocupam stock e não se aprova acima do total', async () => {
  const from = await day(10)
  const to = await day(12)
  const a = await request(2, from, to)
  const b = await request(2, from, to)
  assert.equal(await available(from, to), 3, 'pendentes não ocupam')

  await setStatus(a, 'approved')
  assert.equal(await available(from, to), 1)
  assert.equal(await available(await day(13), await day(14)), 3)
  await assert.rejects(setStatus(b, 'approved'), /Stock insuficiente/)

  await setStatus(a, 'cancelled')
  await setStatus(b, 'approved')
  assert.equal(await available(from, to), 1)
})

test('o pico é por dia, não a soma do intervalo', async () => {
  const a = await request(2, await day(20), await day(21))
  const b = await request(2, await day(22), await day(23))
  await setStatus(a, 'approved')
  await setStatus(b, 'approved')
  assert.equal(await available(await day(20), await day(23)), 1)
})

test('transições de estado, entrega e devolução', async () => {
  const id = await request(3, await day(0), await day(0))
  await assert.rejects(setStatus(id, 'returned'), /não permitida/)
  await setStatus(id, 'approved')
  await setStatus(id, 'picked_up')

  // Entrega em atraso: continua a ocupar hoje.
  await db.query(
    `update reservations
     set start_date = public.today() - 3, end_date = public.today() - 2,
         pickup_date = public.today() - 3, return_date = public.today() - 2
     where id = $1`,
    [id],
  )
  assert.equal(await available(await day(0), await day(0)), 0)
  assert.equal(await available(await day(1), await day(1)), 3)

  await setStatus(id, 'returned')
  assert.equal(await available(await day(0), await day(0)), 3)
  await assert.rejects(setStatus(id, 'approved'), /não permitida/)
})

test('entrega antecipada respeita reservas aprovadas entretanto', async () => {
  // Material próprio, para as reservas dos outros testes não contarem.
  const [m] = await admin(
    `insert into materials (name, total_quantity) values ('Tenda', 3) returning id`,
  )
  const pedir = async (from, to) => request(2, await day(from), await day(to), user2, m.id)
  const livres = async (offset) => {
    const d = await day(offset)
    return (await anon(`select get_availability($1, $2, $3) as n`, [m.id, d, d]))[0].n
  }

  const antes = await pedir(10, 11)
  const depois = await pedir(30, 31)
  await setStatus(antes, 'approved')
  await setStatus(depois, 'approved')

  // Levantar "depois" já hoje chocaria com "antes" (dias 10 e 11).
  await assert.rejects(setStatus(depois, 'picked_up'), /Stock insuficiente/)

  await setStatus(antes, 'cancelled')
  await setStatus(depois, 'picked_up')
  assert.equal(await livres(2), 1, 'ocupa desde o dia do levantamento')
})

test('para pedir material é preciso uma conta com perfil ativo', async () => {
  const d = await day(50)
  await assert.rejects(request(1, d, d, anon), /permission denied/)
  await assert.rejects(request(1, d, d, other), /conta ativa/)

  await admin('select admin_set_active($1, false)', [USER2])
  await assert.rejects(request(1, d, d, user2), /conta ativa/)
  assert.deepEqual(await user2('select * from my_reservations()'), [])
  await admin('select admin_set_active($1, true)', [USER2])
  await request(1, d, d, user2)
})

test('cada pessoa vê só os seus pedidos, com os dados do perfil', async () => {
  const d = await day(51)
  const id = await request(1, d, d)

  const meus = await user('select * from my_reservations()')
  const deles = await user2('select * from my_reservations()')
  assert.ok(meus.some((r) => r.id === id))
  assert.ok(!deles.some((r) => r.id === id))
  assert.deepEqual(await user('select * from reservations'), [])
  await user(`update reservations set status = 'approved' where id = $1`, [id])

  const [r] = await admin('select * from reservations where id = $1', [id])
  assert.equal(r.status, 'pending')
  assert.equal(r.requester_name, 'Ana')
  assert.equal(r.requester_email, 'ana@example.test')
  assert.equal(r.requester_phone, '910000000')
})

test('só o admin gere contas, e ninguém se promove', async () => {
  assert.equal((await admin('select is_admin() as v'))[0].v, true)
  assert.equal((await user('select is_admin() as v'))[0].v, false)

  await assert.rejects(criarPerfil(user, OTHER, 'Intruso', 'admin'), /Sem permissão/)
  await assert.rejects(criarPerfil(other, OTHER, 'Intruso', 'admin'), /Sem permissão/)
  await assert.rejects(criarPerfil(anon, OTHER, 'Intruso', 'admin'), /permission denied/)
  await assert.rejects(user(`select criar_admin('ana@example.test')`), /permission denied/)
  await assert.rejects(user(`update profiles set role = 'admin'`), /permission denied/)
  await assert.rejects(user('select admin_set_active($1, false)', [ADMIN]), /Sem permissão/)
  await assert.rejects(admin('select admin_set_active($1, false)', [ADMIN]), /própria conta/)
  await assert.rejects(criarPerfil(admin, OTHER, 'Mau papel', 'root'), /check constraint/)

  assert.equal((await user('select * from profiles')).length, 1)
  assert.equal((await admin('select * from profiles')).length, 3)
})

test('criar_admin promove um utilizador pelo SQL Editor', async () => {
  await assert.rejects(db.query(`select criar_admin('ninguem@example.test')`), /Não existe/)
  await db.query(`select criar_admin('X@example.test', 'Outra Admin')`)
  assert.equal((await other('select is_admin() as v'))[0].v, true)
  await admin('select admin_set_active($1, false)', [OTHER])
  assert.equal((await other('select is_admin() as v'))[0].v, false)
})

test('limite de pedidos pendentes por conta', async () => {
  const d = await day(60)
  const [m] = await admin(`insert into materials (name, total_quantity) values ('Cabo', 50) returning id`)
  const pendentes = (await user2(`select * from my_reservations()`)).filter((r) => r.status === 'pending')
  for (let i = pendentes.length; i < 10; i++) await request(1, d, d, user2, m.id)
  await assert.rejects(request(1, d, d, user2, m.id), /10 pedidos/)
})

const criarMaterial = async (name, total) =>
  (await admin('insert into materials (name, total_quantity) values ($1, $2) returning id', [name, total]))[0].id

const livresEm = async (id, d) =>
  (await anon('select get_availability($1, $2, $2) as n', [id, d]))[0].n

test('uma reserva junta vários materiais com nome e datas', async () => {
  const mesa = await criarMaterial('Mesa', 4)
  const cadeira = await criarMaterial('Cadeira', 10)
  const id = await requestSet([[mesa, 2], [cadeira, 8]], await day(70), await day(72), user, 'Workshop')

  const minha = (await user('select * from my_reservations()')).find((r) => r.id === id)
  assert.equal(minha.name, 'Workshop')
  assert.deepEqual(minha.items.map((i) => [i.name, i.quantity]), [['Cadeira', 8], ['Mesa', 2]])

  const [{ n }] = await admin('select count(*)::int as n from reservation_items where reservation_id = $1', [id])
  assert.equal(n, 2)
})

test('o conjunto é aceite todo ou não é aceite', async () => {
  const mesa = await criarMaterial('Banco', 4)
  const cadeira = await criarMaterial('Estrado', 10)
  const d = await day(80)
  const contar = async () => (await admin('select count(*)::int as n from reservations'))[0].n

  // Um material em falta anula o pedido inteiro.
  const antes = await contar()
  await assert.rejects(requestSet([[mesa, 1], [cadeira, 11]], d, d), /"Estrado"/)
  assert.equal(await contar(), antes)

  const primeira = await requestSet([[mesa, 2], [cadeira, 8]], d, d)
  const segunda = await requestSet([[mesa, 1], [cadeira, 5]], d, d)
  await setStatus(primeira, 'approved')
  await assert.rejects(setStatus(segunda, 'approved'), /Stock insuficiente de "Estrado"/)
  assert.equal(await livresEm(mesa, d), 2, 'a mesa da segunda não ficou presa')
  assert.equal(await livresEm(cadeira, d), 2)

  await setStatus(primeira, 'cancelled')
  await setStatus(segunda, 'approved')
  assert.equal(await livresEm(cadeira, d), 5)
})

test('materiais de uma reserva só se gravam pela função', async () => {
  const insert = `insert into reservation_items values (gen_random_uuid(), '${material.id}', 1)`
  await assert.rejects(anon('select * from reservation_items'), /permission denied/)
  assert.deepEqual(await user('select * from reservation_items'), [])
  await assert.rejects(user(insert), /permission denied/)
  await assert.rejects(admin(insert), /permission denied/)
  await assert.rejects(
    admin(`insert into reservations (name, requester_name, requester_email, start_date, end_date)
           values ('xx', 'x', 'x@x.pt', current_date, current_date)`),
    /permission denied/,
  )
})

test('um pedido anterior aos conjuntos passa a conjunto de um material', async () => {
  const rows = await admin(`
    select r.name, r.requester_name, i.quantity
    from reservations r
    join reservation_items i on i.reservation_id = r.id
    join materials m on m.id = i.material_id
    where m.code = 'ANTIGO'`)
  assert.deepEqual(rows, [{ name: 'Reserva de Material antigo', requester_name: 'Antiga', quantity: 2 }])
})

const aprovar = async (id, pickup, retorno) =>
  admin(`update reservations set status = 'approved', pickup_date = $2, return_date = $3 where id = $1`, [
    id,
    pickup,
    retorno,
  ])

const datas = async (id) =>
  (await admin('select pickup_date::text as e, return_date::text as d from reservations where id = $1', [id]))[0]

test('sem datas indicadas, a aprovação usa as datas pedidas', async () => {
  const m = await criarMaterial('Lanterna', 1)
  const id = await requestSet([[m, 1]], await day(90), await day(91))
  assert.deepEqual(await datas(id), { e: null, d: null })
  await setStatus(id, 'approved')
  assert.deepEqual(await datas(id), { e: await day(90), d: await day(91) })
})

test('o admin marca a entrega e a devolução, e o stock segue essas datas', async () => {
  const m = await criarMaterial('Gerador', 1)
  const id = await requestSet([[m, 1]], await day(100), await day(101))
  await assert.rejects(aprovar(id, await day(101), await day(100)), /antes da entrega/)
  await assert.rejects(aprovar(id, await day(99), await day(300)), /180 dias/)

  await aprovar(id, await day(99), await day(103))
  assert.equal(await livresEm(m, await day(98)), 1)
  assert.equal(await livresEm(m, await day(99)), 0)
  assert.equal(await livresEm(m, await day(103)), 0)
  assert.equal(await livresEm(m, await day(104)), 1)

  const minha = (await user('select * from my_reservations()')).find((r) => r.id === id)
  assert.ok(minha.pickup_date && minha.return_date)
})

test('não se marcam datas que choquem com outra reserva', async () => {
  const m = await criarMaterial('Plataforma', 1)
  const primeira = await requestSet([[m, 1]], await day(110), await day(111))
  const segunda = await requestSet([[m, 1]], await day(115), await day(116))
  await aprovar(primeira, await day(110), await day(111))
  // As datas pedidas não chocam, mas as marcadas sim.
  await assert.rejects(aprovar(segunda, await day(111), await day(116)), /Stock insuficiente/)
  await aprovar(segunda, await day(112), await day(116))
})

test('quem pede não altera as datas', async () => {
  const m = await criarMaterial('Rádio', 1)
  const id = await requestSet([[m, 1]], await day(120), await day(121))
  await user(`update reservations set pickup_date = public.today(), return_date = public.today() where id = $1`, [id])
  assert.deepEqual(await datas(id), { e: null, d: null })
})

test('uma reserva aprovada antes desta versão ganha as datas pedidas', async () => {
  const [r] = await admin(`
    select pickup_date = start_date as e, return_date = end_date as d
    from reservations where name = 'Aprovada antiga'`)
  assert.deepEqual(r, { e: true, d: true })
})

const categoria = async (name) =>
  (await admin('insert into categories (name) values ($1) returning id', [name]))[0].id

const local = async (name, parent = null) =>
  (await admin('insert into locations (name, parent_id) values ($1, $2) returning id', [name, parent]))[0].id

const rotulos = async (id) =>
  (await admin('select category_group, category, location from materials where id = $1', [id]))[0]

test('o que estava escrito à mão passa para as listas sem repetidos', async () => {
  const [a, b] = await admin(
    `select category_group, location, category_id, location_id from materials
     where code like 'ANTIGO%' order by code`,
  )
  assert.ok(a.category_id && a.location_id)
  assert.equal(a.category_id, b.category_id)
  assert.equal(a.location_id, b.location_id)
  assert.equal(a.category_group.toLowerCase(), 'antiguidades')
  assert.equal(a.category_group, b.category_group)
  assert.equal(a.location.toLowerCase(), 'cave')
})

test('categoria e local do material seguem as listas, com o caminho completo', async () => {
  const cat = await categoria('Som')
  const armazem = await local('Armazém')
  const estante = await local('Estante 2', armazem)
  const prateleira = await local('Prateleira B', estante)
  const [m] = await admin(
    `insert into materials (name, category_id, location_id, category, location)
     values ('Microfone', $1, $2, 'à mão', 'à mão') returning id`,
    [cat, prateleira],
  )
  assert.deepEqual(await rotulos(m.id), {
    category_group: 'Som',
    category: '',
    location: 'Armazém › Estante 2 › Prateleira B',
  })

  await admin(`update categories set name = 'Áudio' where id = $1`, [cat])
  await admin(`update locations set name = 'Armazém Norte' where id = $1`, [armazem])
  assert.deepEqual(await rotulos(m.id), {
    category_group: 'Áudio',
    category: '',
    location: 'Armazém Norte › Estante 2 › Prateleira B',
  })

  await admin('update locations set parent_id = null where id = $1', [estante])
  assert.equal((await rotulos(m.id)).location, 'Estante 2 › Prateleira B')

  await admin('update materials set category_id = null, location_id = null where id = $1', [m.id])
  assert.deepEqual(await rotulos(m.id), { category_group: '', category: '', location: '' })
})

test('um local não fica dentro de si próprio e não se apaga o que está em uso', async () => {
  const sala = await local('Sala')
  const armario = await local('Armário', sala)
  const gaveta = await local('Gaveta', armario)
  const mover = (id, parent) => admin('update locations set parent_id = $2 where id = $1', [id, parent])
  await assert.rejects(mover(sala, gaveta), /dentro de si próprio/)
  await assert.rejects(mover(sala, sala), /dentro de si próprio|check constraint/)

  await assert.rejects(local('armário', sala), /duplicate key/)
  await assert.rejects(local('sala'), /duplicate key/)
  await local('Armário', gaveta) // o mesmo nome noutro sítio é permitido
  await assert.rejects(local('A › B'), /check constraint/)

  const cat = await categoria('Ferramentas')
  await assert.rejects(categoria('FERRAMENTAS'), /duplicate key/)
  const outra = await local('Vitrina')
  await admin(`insert into materials (name, category_id, location_id) values ('Serra', $1, $2)`, [cat, outra])

  await assert.rejects(admin('delete from locations where id = $1', [sala]), /foreign key/)
  await assert.rejects(admin('delete from locations where id = $1', [outra]), /foreign key/)
  await assert.rejects(admin('delete from categories where id = $1', [cat]), /foreign key/)
})

test('só o admin vê e altera categorias e locais', async () => {
  for (const tabela of ['categories', 'locations']) {
    await assert.rejects(anon(`select * from ${tabela}`), /permission denied/)
    assert.deepEqual(await user(`select * from ${tabela}`), [])
    await assert.rejects(user(`insert into ${tabela} (name) values ('x')`), /row-level security/)
  }
  await assert.rejects(user('select location_path(gen_random_uuid())'), /permission denied/)
})

const grupo = async (name) =>
  (await admin('select id from categories where parent_id is null and name = $1', [name]))[0]?.id
const dentro = async (name, parent) =>
  (await admin('insert into categories (name, parent_id) values ($1, $2) returning id', [name, parent]))[0].id
const moverCategoria = (id, parent) =>
  admin('update categories set parent_id = $2 where id = $1', [id, parent])

test('os quatro grupos existem e os talheres passam para a cozinha', async () => {
  for (const name of ['Material de cozinha', 'Comida', 'Material de oficina', 'Material de jogos']) {
    assert.ok(await grupo(name), name)
  }
  const [facas] = await admin(`select category_group, category from materials where code = 'FACAS'`)
  assert.deepEqual(facas, { category_group: 'Material de cozinha', category: 'Talheres' })
})

test('as categorias têm só dois níveis', async () => {
  const cozinha = await grupo('Material de cozinha')
  const oficina = await grupo('Material de oficina')
  const panelas = await dentro('Panelas', cozinha)

  await assert.rejects(dentro('Terceiro nível', panelas), /dois níveis/)
  await assert.rejects(moverCategoria(oficina, panelas), /dois níveis/)
  await assert.rejects(moverCategoria(cozinha, oficina), /não pode ir para dentro/)
  await assert.rejects(dentro('panelas', cozinha), /duplicate key/)
  await dentro('Panelas', oficina) // o mesmo nome noutro grupo é permitido
})

test('o material acompanha o grupo e a categoria', async () => {
  const jogos = await grupo('Material de jogos')
  const comida = await grupo('Comida')
  const tabuleiro = await dentro('Tabuleiro', jogos)
  const [m] = await admin(`insert into materials (name, category_id) values ('Xadrez', $1) returning id`, [
    tabuleiro,
  ])
  const par = async () => {
    const r = await rotulos(m.id)
    return [r.category_group, r.category]
  }
  assert.deepEqual(await par(), ['Material de jogos', 'Tabuleiro'])

  await admin(`update categories set name = 'Jogos' where id = $1`, [jogos])
  assert.deepEqual(await par(), ['Jogos', 'Tabuleiro'])
  await moverCategoria(tabuleiro, comida)
  assert.deepEqual(await par(), ['Comida', 'Tabuleiro'])
  await assert.rejects(admin('delete from categories where id = $1', [comida]), /foreign key/)
})

test('devolver com perdas tira essas unidades do inventário', async () => {
  const m = await criarMaterial('Bolos', 10)
  const id = await requestSet([[m, 6]], await day(130), await day(130))
  await setStatus(id, 'approved')
  await setStatus(id, 'picked_up')
  const devolver = (quem, perdas) =>
    quem('select return_reservation($1, $2::text::jsonb)', [id, JSON.stringify(perdas)])

  await assert.rejects(devolver(user, {}), /Sem permissão/)
  await devolver(admin, { [m]: 99 }) // acima do pedido: fica limitado às 6 unidades
  const [r] = await admin(
    `select r.status, i.lost_quantity as lost, m.total_quantity as total
     from reservations r join reservation_items i on i.reservation_id = r.id
     join materials m on m.id = i.material_id where r.id = $1`,
    [id],
  )
  assert.deepEqual(r, { status: 'returned', lost: 6, total: 4 })
  await assert.rejects(devolver(admin, {}), /já não está entregue/)
})

test('a garrafeira só aparece a quem tem permissão', async () => {
  const garrafeira = await grupo('Garrafeira')
  assert.ok(await grupo('Material de acampamento'))
  const [vinho] = await admin(
    `insert into materials (name, total_quantity, category_id) values ('Vinho tinto', 6, $1) returning id`,
    [garrafeira],
  )
  const ve = async (who) => (await who('select id from materials where id = $1', [vinho.id])).length
  const livres = async (who, d) =>
    (await who('select get_availability($1, $2, $2) as n', [vinho.id, d]))[0].n
  const d = await day(140)

  assert.equal(await ve(anon), 0)
  assert.equal(await ve(user2), 0)
  assert.equal(await ve(admin), 1)
  assert.equal(await livres(user2, d), 0)
  await assert.rejects(requestSet([[vinho.id, 1]], d, d, user2), /suficientes|disponível/)
  await assert.rejects(user2('select admin_set_garrafeira($1, true)', [USER2]), /Sem permissão/)

  await admin('select admin_set_garrafeira($1, true)', [USER2])
  assert.equal(await ve(user2), 1)
  assert.equal(await livres(user2, d), 6)
  // Testes anteriores deixam esta conta no limite de pedidos pendentes.
  await admin(`update reservations set status = 'cancelled' where user_id = $1 and status = 'pending'`, [USER2])
  await requestSet([[vinho.id, 2]], d, d, user2)
  assert.equal(await ve(user), 0) // a permissão é de cada conta

  await assert.rejects(
    admin(`update categories set name = 'Bebidas' where id = $1`, [garrafeira]),
    /não pode mudar/,
  )
})

test('material com reservas não se apaga', async () => {
  await assert.rejects(admin('delete from materials where id = $1', [material.id]), /foreign key/)
  await admin('delete from materials where id = $1', [hidden.id])
})
