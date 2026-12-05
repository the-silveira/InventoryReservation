// Função "contas": cria contas e define palavras-passe. Só para administradores.
// Corre no Supabase, por isso a chave secreta nunca chega ao browser.
// Manter "Verify JWT" ligado.
import { createClient } from 'npm:@supabase/supabase-js@^2'
import { corsHeaders } from 'npm:@supabase/supabase-js@^2/cors'

/** Chaves novas (dicionário JSON); as antigas servem de recurso. */
function apiKey(dictionary: string, legacy: string): string {
  const keys = Deno.env.get(dictionary)
  return (keys && JSON.parse(keys).default) || Deno.env.get(legacy)!
}

const reply = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: corsHeaders })

const fail = (message: string, status = 400) => reply(status, { error: message })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return fail('Método não suportado.', 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const options = { auth: { persistSession: false, autoRefreshToken: false } }

  // Com a sessão de quem chamou, para as regras da base de dados se aplicarem.
  const caller = createClient(url, apiKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), {
    ...options,
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: isAdmin } = await caller.rpc('is_admin')
  if (isAdmin !== true) return fail('Só um administrador pode fazer isto.', 403)

  const body = await req.json().catch(() => null)
  if (!body) return fail('Pedido inválido.')

  const password = String(body.password ?? '')
  if (password.length < 8) return fail('A palavra-passe precisa de pelo menos 8 caracteres.')

  const service = createClient(url, apiKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'), options)

  if (body.action === 'password') {
    // Só contas desta aplicação (as que têm perfil).
    const { data: profile } = await caller
      .from('profiles')
      .select('user_id')
      .eq('user_id', body.user_id)
      .maybeSingle()
    if (!profile) return fail('Conta não encontrada.', 404)

    const { error } = await service.auth.admin.updateUserById(profile.user_id, { password })
    return error ? fail(error.message) : reply(200, { ok: true })
  }

  if (body.action === 'create') {
    const name = String(body.name ?? '').trim()
    const email = String(body.email ?? '').trim().toLowerCase()
    const phone = String(body.phone ?? '').trim()
    const role = body.role === 'admin' ? 'admin' : 'user'

    if (name.length < 2 || name.length > 120) return fail('Indique o nome.')
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('Indique um email válido.')
    if (phone.length > 40) return fail('Telefone demasiado longo.')

    const created = await service.auth.admin.createUser({ email, password, email_confirm: true })
    if (created.error) {
      return fail(
        created.error.code === 'email_exists'
          ? 'Já existe um utilizador com esse email.'
          : created.error.message,
      )
    }

    const { error } = await caller.rpc('admin_create_profile', {
      p_user_id: created.data.user.id,
      p_name: name,
      p_phone: phone,
      p_role: role,
    })
    if (error) {
      // Sem perfil a conta não serve para nada: desfazer.
      await service.auth.admin.deleteUser(created.data.user.id)
      return fail(error.message)
    }
    return reply(200, { ok: true })
  }

  return fail('Ação desconhecida.')
})
