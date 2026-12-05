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
for (const file of seguintes) await migrate(file)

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

const request = (qty, from, to, who = user, id = material.id) =>
  who(`select create_reservation($1, $2, $3, $4, '') as id`, [id, qty, from, to]).then(
    (rows) => rows[0].id,
  )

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
  await assert.rejects(request(1, d1, d1, user, hidden.id), /unidades suficientes/)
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
    `update reservations set start_date = public.today() - 3, end_date = public.today() - 2 where id = $1`,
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

test('material com reservas não se apaga', async () => {
  await assert.rejects(admin('delete from materials where id = $1', [material.id]), /foreign key/)
  await admin('delete from materials where id = $1', [hidden.id])
})
