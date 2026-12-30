import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { adminCategoriesService } from '../../services/admin-categories.service'
import { adminStockService, type StockQuery } from '../../services/admin-stock.service'
import { Pagination } from '../../components/ui/Pagination'
import { Table } from '../../components/ui/Table'
import { formatDateTime } from '../../features/orders/order-labels'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { plural } from '../../lib/format'
import type { AdjustStockInput, ManualStockMovementType, StockItem, StockMovementType } from '../../types/stock.types'

function extractErrorMessage(err: unknown, fallback: string): string {
  const message = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data
    ?.message
  if (Array.isArray(message)) return message.join(', ')
  return message ?? fallback
}

const MANUAL_MOVEMENT_LABELS: Record<ManualStockMovementType, string> = {
  reposicion: 'Reposición (suma)',
  ajuste: 'Ajuste (fija un valor)',
  merma: 'Merma (resta)',
  devolucion: 'Devolución (suma)',
}

// `venta` no se ofrece en el alta de ajustes: la registra el sistema al
// acreditarse un pago (CU-05), sólo aparece en el historial.
const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  ...MANUAL_MOVEMENT_LABELS,
  venta: 'Venta (pedido pagado)',
}

const FILTER_CLASSES = 'rounded border border-neutral-300 px-2 py-1.5'

/** CU-18 Gestionar stock (admin). Filtros y página van en la URL, como en Pedidos. */
export function AdminStock() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const search = params.get('search') ?? ''
  const categoryId = params.get('categoryId') ?? ''
  const status = params.get('status') ?? ''
  const hasFilters = !!(search || categoryId || status)

  const filters: StockQuery = {
    page: Number(params.get('page')) || 1,
    ...(search ? { search } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(status === 'low' ? { onlyLowStock: true } : {}),
    ...(status === 'out' ? { onlyOutOfStock: true } : {}),
  }

  const { data: page, isLoading, isError, isPlaceholderData } = useQuery({
    queryKey: ['admin', 'stock', filters],
    queryFn: () => adminStockService.list(filters),
    placeholderData: keepPreviousData,
  })
  const { data: categories } = useQuery({
    queryKey: ['admin', 'categories'],
    queryFn: () => adminCategoriesService.tree(),
  })

  /** Cambiar un filtro vuelve a la página 1. */
  const setFilter = (key: 'search' | 'categoryId' | 'status', value: string, options?: { replace?: boolean }) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('page')
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    }, options)
  }

  const goToPage = (nextPage: number) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      next.set('page', String(nextPage))
      return next
    })
  }

  // La búsqueda pasa a la URL al dejar de tipear; `replace` evita una entrada
  // del historial por cada pausa.
  const [searchText, setSearchText] = useState(search)
  const debouncedSearch = useDebouncedValue(searchText)
  useEffect(() => {
    if (debouncedSearch.trim() !== search) setFilter('search', debouncedSearch.trim(), { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo reacciona al texto ya estabilizado
  }, [debouncedSearch])

  // Si la URL cambió por fuera del buscador ("Limpiar", "atrás", el link del
  // menú), el texto la sigue.
  const [lastSearch, setLastSearch] = useState(search)
  if (search !== lastSearch) {
    setLastSearch(search)
    if (search !== debouncedSearch.trim()) setSearchText(search)
  }

  const clearFilters = () => {
    setSearchText('')
    setParams(new URLSearchParams())
  }

  const [adjusting, setAdjusting] = useState<StockItem | null>(null)
  const [adjustForm, setAdjustForm] = useState<AdjustStockInput>({
    type: 'reposicion',
    quantity: 0,
    reason: '',
  })
  const [historyOf, setHistoryOf] = useState<StockItem | null>(null)
  const [thresholdOf, setThresholdOf] = useState<StockItem | null>(null)
  const [thresholdValue, setThresholdValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  const { data: history } = useQuery({
    queryKey: ['admin', 'stock', 'history', historyOf?.variantId],
    queryFn: () => adminStockService.history(historyOf!.variantId),
    enabled: !!historyOf,
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['admin', 'stock'] })

  const adjustMutation = useMutation({
    mutationFn: ({ variantId, input }: { variantId: string; input: AdjustStockInput }) =>
      adminStockService.adjust(variantId, input),
    onSuccess: () => {
      setAdjusting(null);
      setAdjustForm({ type: 'reposicion', quantity: 0, reason: '' })
      invalidate()
    },
    onError: (err) => setError(extractErrorMessage(err, 'No se pudo ajustar el stock')),
  })

  const thresholdMutation = useMutation({
    mutationFn: ({ productId, value }: { productId: string; value: number | null }) =>
      adminStockService.setThreshold(productId, value),
    onSuccess: () => {
      setThresholdOf(null)
      invalidate()
    },
    onError: (err) => setError(extractErrorMessage(err, 'No se pudo actualizar el umbral')),
  })

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-semibold text-neutral-800">Stock</h1>

      <div className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-neutral-200 bg-white p-4 text-sm">
        <label className="flex min-w-48 flex-1 flex-col gap-1">
          <span className="text-neutral-600">Buscar</span>
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Producto, marca o SKU"
            className={FILTER_CLASSES}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-neutral-600">Categoría</span>
          <select
            value={categoryId}
            onChange={(e) => setFilter('categoryId', e.target.value)}
            className={FILTER_CLASSES}
          >
            <option value="">Todas</option>
            {categories?.flatMap((parent) => [
              <option key={parent.id} value={parent.id}>
                {parent.name}
              </option>,
              ...parent.children.map((child) => (
                <option key={child.id} value={child.id}>
                  {`\u00a0\u00a0\u00a0${child.name}`}
                </option>
              )),
            ])}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-neutral-600">Estado</span>
          <select value={status} onChange={(e) => setFilter('status', e.target.value)} className={FILTER_CLASSES}>
            <option value="">Todos</option>
            <option value="low">Stock bajo</option>
            <option value="out">Sin stock</option>
          </select>
        </label>
        {hasFilters && (
          <button type="button" onClick={clearFilters} className="rounded border border-neutral-300 px-3 py-1.5">
            Limpiar
          </button>
        )}
      </div>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      {page && <p className="mt-4 text-sm text-neutral-500">{plural(page.total, 'variante', 'variantes')}</p>}

      <div className={`mt-2 rounded-lg bg-white p-4 shadow ${isPlaceholderData ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <p>Cargando…</p>
        ) : isError ? (
          <p className="text-red-600">No pudimos cargar el stock.</p>
        ) : (
          <Table
            rows={page?.items ?? []}
            rowKey={(r) => r.variantId}
            emptyMessage={hasFilters ? 'Ninguna variante coincide con los filtros' : undefined}
            columns={[
              { header: 'Producto', render: (r) => r.productName },
              { header: 'SKU', render: (r) => r.sku },
              {
                header: 'Atributos',
                render: (r) => Object.entries(r.attributes).map(([k, v]) => `${k}: ${v}`).join(', '),
              },
              { header: 'Total', render: (r) => r.stockTotal },
              { header: 'Reservado', render: (r) => r.stockReserved },
              { header: 'Disponible', render: (r) => r.stockAvailable },
              {
                header: 'Estado',
                render: (r) =>
                  r.isOutOfStock ? (
                    <span className="text-red-600">Sin stock</span>
                  ) : r.isLowStock ? (
                    <span className="text-amber-600">Stock bajo</span>
                  ) : (
                    <span className="text-green-700">OK</span>
                  ),
              },
              {
                header: 'Acciones',
                render: (r) => (
                  <div className="flex gap-3 text-sm">
                    <button type="button" className="underline" onClick={() => setAdjusting(r)}>
                      Ajustar
                    </button>
                    <button type="button" className="underline" onClick={() => setHistoryOf(r)}>
                      Historial
                    </button>
                    <button
                      type="button"
                      className="underline"
                      onClick={() => {
                        setThresholdOf(r)
                        setThresholdValue(r.productLowStockThreshold?.toString() ?? '')
                      }}
                    >
                      Umbral
                    </button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </div>

      {page && (
        <div className="mt-3">
          <Pagination page={page.page} totalPages={page.totalPages} onChange={goToPage} />
        </div>
      )}

      {adjusting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setError(null)
              adjustMutation.mutate({ variantId: adjusting.variantId, input: adjustForm })
            }}
            className="w-full max-w-sm space-y-3 rounded-lg bg-white p-6 shadow-lg"
          >
            <h2 className="font-semibold text-neutral-800">Ajustar stock — {adjusting.sku}</h2>
            <p className="text-sm text-neutral-600">
              Total: {adjusting.stockTotal} · Reservado: {adjusting.stockReserved} · Disponible:{' '}
              {adjusting.stockAvailable}
            </p>
            <select
              value={adjustForm.type}
              onChange={(e) =>
                setAdjustForm({ ...adjustForm, type: e.target.value as ManualStockMovementType })
              }
              className="w-full rounded border border-neutral-300 px-3 py-2"
            >
              {Object.entries(MANUAL_MOVEMENT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              value={adjustForm.quantity}
              onChange={(e) => setAdjustForm({ ...adjustForm, quantity: Number(e.target.value) })}
              placeholder="Cantidad" aria-label="Cantidad"
              className="w-full rounded border border-neutral-300 px-3 py-2"
              required
            />
            <input
              value={adjustForm.reason}
              onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })}
              placeholder="Motivo" aria-label="Motivo"
              className="w-full rounded border border-neutral-300 px-3 py-2"
              required
            />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-3">
              <button type="button" className="text-sm underline" onClick={() => setAdjusting(null)}>
                Cancelar
              </button>
              <button
                type="submit"
                disabled={adjustMutation.isPending}
                className="rounded bg-primary hover:bg-primary-hover px-4 py-2 text-sm text-on-primary disabled:opacity-50"
              >
                Aplicar
              </button>
            </div>
          </form>
        </div>
      )}

      {historyOf && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg">
            <h2 className="font-semibold text-neutral-800">Historial — {historyOf.sku}</h2>
            <div className="mt-3 max-h-80 space-y-2 overflow-y-auto text-sm">
              {(history ?? []).map((m) => (
                <div key={m.id} className="border-b border-neutral-100 pb-2">
                  <p>
                    <strong>{MOVEMENT_LABELS[m.type]}</strong> · cantidad {m.quantity} → total{' '}
                    {m.resultingStockTotal}
                  </p>
                  <p className="text-neutral-500">
                    {formatDateTime(m.createdAt)} ·{' '}
                    {m.actor ? `${m.actor.firstName} ${m.actor.lastName}` : 'Sistema'}
                  </p>
                  {m.reason && <p className="text-neutral-600">{m.reason}</p>}
                </div>
              ))}
              {(history ?? []).length === 0 && <p className="text-neutral-500">Sin movimientos.</p>}
            </div>
            <div className="mt-4 flex justify-end">
              <button type="button" className="text-sm underline" onClick={() => setHistoryOf(null)}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {thresholdOf && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setError(null)
              thresholdMutation.mutate({
                productId: thresholdOf.productId,
                value: thresholdValue === '' ? null : Number(thresholdValue),
              })
            }}
            className="w-full max-w-sm space-y-3 rounded-lg bg-white p-6 shadow-lg"
          >
            <h2 className="font-semibold text-neutral-800">Umbral de stock bajo — {thresholdOf.productName}</h2>
            <input
              type="number"
              min={0}
              value={thresholdValue}
              onChange={(e) => setThresholdValue(e.target.value)}
              placeholder="Dejar vacío para usar el default (5)" aria-label="Umbral de stock bajo (vacío = 5)"
              className="w-full rounded border border-neutral-300 px-3 py-2"
            />
            <div className="flex justify-end gap-3">
              <button type="button" className="text-sm underline" onClick={() => setThresholdOf(null)}>
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded bg-primary hover:bg-primary-hover px-4 py-2 text-sm text-on-primary"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  )
}
