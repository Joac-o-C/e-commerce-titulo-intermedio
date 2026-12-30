import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { adminCategoriesService } from '../../services/admin-categories.service'
import { adminStockService } from '../../services/admin-stock.service'
import type { CategoryNode } from '../../types/category.types'
import type { StockItem } from '../../types/stock.types'
import { AdminStock } from './Stock'

const category = (id: string, name: string, children: CategoryNode[] = []): CategoryNode => ({
  id, name, children, description: null, parentId: null, order: 0, isVisible: true, isActive: true, productCount: 1,
})

const item: StockItem = {
  variantId: 'v-1', sku: 'REM-M', attributes: { Talle: 'M' }, productId: 'p-1', productName: 'Remera',
  stockTotal: 5, stockReserved: 0, stockAvailable: 5, lowStockThreshold: 3, productLowStockThreshold: null,
  isLowStock: false, isOutOfStock: false,
}

function Location() {
  return <output data-testid="url">{useLocation().search}</output>
}

function renderStock(url = '/admin/stock') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <AdminStock />
        <Link to="/admin/stock">Menú stock</Link>
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

let list: MockInstance<typeof adminStockService.list>
const expectUrl = (search: string) => waitFor(() => expect(screen.getByTestId('url').textContent).toBe(search))
const expectQuery = (query: object) => waitFor(() => expect(list).toHaveBeenLastCalledWith(query))

describe('filtros de stock (CU-18)', () => {
  beforeEach(() => {
    // Se crea en cada test: `restoreMocks` lo deshace al terminar.
    list = vi.spyOn(adminStockService, 'list').mockImplementation(async (query) => ({ items: [item], page: query.page ?? 1, total: 120, totalPages: 3 }))
    vi.spyOn(adminCategoriesService, 'tree').mockResolvedValue([category('c-1', 'Ropa', [category('c-2', 'Remeras')])])
  })

  it('la búsqueda se aplica una sola vez, al dejar de tipear, y vuelve a la página 1', async () => {
    renderStock('/admin/stock?page=2')
    await expectQuery({ page: 2 })

    await userEvent.type(screen.getByLabelText('Buscar'), ' rem ')

    await expectUrl('?search=rem')
    await expectQuery({ page: 1, search: 'rem' })
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('categoría y estado se combinan', async () => {
    renderStock()
    await screen.findByRole('option', { name: 'Remeras' })

    await userEvent.selectOptions(screen.getByLabelText('Categoría'), 'c-2')
    await expectQuery({ page: 1, categoryId: 'c-2' })
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'Stock bajo')
    await expectQuery({ page: 1, categoryId: 'c-2', onlyLowStock: true })
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'Sin stock')
    await expectQuery({ page: 1, categoryId: 'c-2', onlyOutOfStock: true })
    await expectUrl('?categoryId=c-2&status=out')
  })

  it('toma los filtros de la URL y paginar los conserva', async () => {
    renderStock('/admin/stock?search=rem&status=low')
    await screen.findByText('Página 1 de 3')
    expect(screen.getByLabelText('Buscar')).toHaveValue('rem')

    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }))

    await expectQuery({ page: 2, search: 'rem', onlyLowStock: true })
    await expectUrl('?search=rem&status=low&page=2')
  })

  it('"Limpiar" saca todos los filtros', async () => {
    renderStock('/admin/stock?search=rem&status=low&page=2')

    await userEvent.click(screen.getByRole('button', { name: 'Limpiar' }))

    await expectUrl('')
    expect(screen.getByLabelText('Buscar')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Limpiar' })).not.toBeInTheDocument()
    await expectQuery({ page: 1 })
  })

  it('si la URL cambia por fuera, el buscador la sigue', async () => {
    renderStock('/admin/stock?search=rem')

    await userEvent.click(screen.getByRole('link', { name: 'Menú stock' }))

    await waitFor(() => expect(screen.getByLabelText('Buscar')).toHaveValue(''))
    await expectUrl('')
  })

  it('avisa si no hay resultados y si falla la carga', async () => {
    list.mockResolvedValueOnce({ items: [], page: 1, total: 0, totalPages: 0 })
    renderStock('/admin/stock?search=nada')
    expect(await screen.findByText('Ninguna variante coincide con los filtros')).toBeInTheDocument()

    list.mockRejectedValueOnce(new Error('500'))
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'Sin stock')
    expect(await screen.findByText('No pudimos cargar el stock.')).toBeInTheDocument()
  })
})
