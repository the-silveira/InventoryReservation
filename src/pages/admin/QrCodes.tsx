import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DownloadIcon, PrinterIcon } from '../../icons'
import { isLocalSite, materialUrl, siteUrl, supabase, useLoad, type Material } from '../../lib'
import { downloadQr, Empty, ErrorBox, Loading, QrImage } from '../../ui'

export default function QrCodes() {
  const [params] = useSearchParams()
  const code = params.get('codigo')
  return <Labels key={code ?? ''} code={code} />
}

function Labels({ code }: { code: string | null }) {
  const { data, error, loading } = useLoad<Material[]>(
    () => supabase.from('materials').select('*').order('code'),
    [],
  )
  // null = ainda sem escolhas: fica selecionado todo o material ativo.
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const shown = (data ?? []).filter((m) => !code || m.code === code)
  const selected = picked ?? new Set(shown.filter((m) => code || m.active).map((m) => m.id))

  function toggle(id: string) {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    setPicked(next)
  }

  return (
    <>
      <div className="no-print">
        <div className="page-head">
          <h1>Códigos QR</h1>
          <button
            className="btn btn-primary"
            disabled={selected.size === 0}
            onClick={() => window.print()}
          >
            <PrinterIcon /> Imprimir etiquetas ({selected.size})
          </button>
        </div>
        <p className="muted">
          Cada código abre a página do material em <code>{siteUrl}</code>
        </p>
        <div className="alerts">
          {isLocalSite && (
            <p className="alert">
              Atenção: este endereço só funciona neste computador. Antes de imprimir etiquetas,
              publique o site ou defina <code>VITE_SITE_URL</code>.
            </p>
          )}
          <ErrorBox message={error} />
        </div>
        <div className="chips">
          {code ? (
            <Link to="/admin/qr" className="btn btn-sm">
              Ver todo o material
            </Link>
          ) : (
            <>
              <button className="btn btn-sm" onClick={() => setPicked(new Set(shown.map((m) => m.id)))}>
                Selecionar tudo
              </button>
              <button className="btn btn-sm" onClick={() => setPicked(new Set())}>
                Limpar seleção
              </button>
            </>
          )}
        </div>
        {loading && <Loading />}
        {!loading && !error && shown.length === 0 && (
          <Empty title="Sem material">Adicione material para gerar códigos.</Empty>
        )}
      </div>

      <div className="labels">
        {shown.map((m) => (
          <div
            key={m.id}
            className={selected.has(m.id) ? 'label-wrap' : 'label-wrap off no-print'}
          >
            <div className="label">
              <span className="label-hole" />
              <QrImage text={materialUrl(m.code)} label={`Código QR de ${m.name}`} />
              <span className="label-code">{m.code}</span>
              <span className="label-name">{m.name}</span>
              <span className="label-hint">Leia o código para reservar</span>
            </div>
            <div className="label-actions no-print">
              <label className="check">
                <input type="checkbox" checked={selected.has(m.id)} onChange={() => toggle(m.id)} />
                Imprimir
              </label>
              <button
                className="btn btn-sm"
                onClick={() => downloadQr(materialUrl(m.code), `qr-${m.code}.png`)}
              >
                <DownloadIcon size={16} /> PNG
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
