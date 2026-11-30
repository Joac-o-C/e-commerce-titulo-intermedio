import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProductDetail } from './ProductDetail'
import { productsService } from '../../services/products.service'
import type { ProductDetail as ProductDetailData } from '../../types/product.types'

const mocks = vi.hoisted(() => ({ authenticated: false, guestAdd: vi.fn(), serverAdd: vi.fn() }))

vi.mock('../../services/products.service', () => ({ productsService: { detail: vi.fn() } }))
vi.mock('../../store/auth.store', () => ({ useAuthStore: (selector: (state: { status: string }) => unknown) => selector({ status: mocks.authenticated ? 'authenticated' : 'unauthenticated' }) }))
vi.mock('../../features/cart/hooks/useGuestCart', () => ({ useGuestCart: () => ({ addItem: mocks.guestAdd }) }))
vi.mock('../../features/cart/hooks/useCartMutations', () => ({ useCartMutations: () => ({ addItem: { mutateAsync: mocks.serverAdd } }) }))
vi.mock('../../store/toast.store', () => ({ useToastStore: (selector: (state: { show: () => void }) => unknown) => selector({ show: vi.fn() }) }))

function product(stockAvailable: number): ProductDetailData {
  return {
    id: 'product-1', name: 'Remera', price: '100', brand: null, description: '', categories: [],
    stockAvailable, isLowStock: stockAvailable > 0, isOutOfStock: stockAvailable === 0,
    mainImageUrl: null, createdAt: '', images: [], relatedProducts: [],
    variants: [{ id: 'variant-1', sku: 'SKU', attributes: {}, stockAvailable, isLowStock: stockAvailable > 0, isOutOfStock: stockAvailable === 0 }],
  }
}

function renderDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/products/product-1']}>
    <Routes><Route path="/products/:id" element={<ProductDetail />} /></Routes>
  </MemoryRouter></QueryClientProvider>)
  return client
}

describe('disponibilidad de la ficha', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.authenticated = false
  })

  afterEach(() => {
    focusManager.setFocused(undefined)
    vi.useRealTimers()
  })

  it.each(['visitante', 'cliente'])('actualiza la ficha cuando el stock se reserva antes de agregar (%s)', async (kind) => {
    mocks.authenticated = kind === 'cliente'
    vi.mocked(productsService.detail).mockResolvedValueOnce(product(3)).mockResolvedValue(product(0))
    mocks.guestAdd.mockResolvedValue({ outcome: 'insufficient_stock', maxAvailable: 0 })
    mocks.serverAdd.mockRejectedValue({ response: { data: { code: 'INSUFFICIENT_STOCK', maxAvailable: 0 } } })
    const user = userEvent.setup()
    renderDetail()

    await user.click(await screen.findByRole('button', { name: 'Agregar al carrito' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sin stock' })).toBeDisabled())
    expect(screen.getByLabelText('Cantidad', { selector: 'input' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Dejar en 0' })).not.toBeInTheDocument()
  })

  it('no permite seleccionar cantidad cero cuando el carrito ya ocupa el disponible', async () => {
    vi.mocked(productsService.detail).mockResolvedValue(product(3))
    mocks.guestAdd.mockResolvedValue({ outcome: 'insufficient_stock', maxAvailable: 0 })
    const user = userEvent.setup()
    renderDetail()

    await user.click(await screen.findByRole('button', { name: 'Agregar al carrito' }))
    expect(await screen.findByText(/no podés agregar más unidades/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dejar en 0' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Cantidad', { selector: 'input' })).toHaveValue(1)
  })

  it('deshabilita la compra cuando el producto ya llega sin stock', async () => {
    vi.mocked(productsService.detail).mockResolvedValue(product(0))
    renderDetail()

    expect(await screen.findByRole('button', { name: 'Sin stock' })).toBeDisabled()
    expect(mocks.guestAdd).not.toHaveBeenCalled()
  })

  it('permite agregar una variante con stock', async () => {
    vi.mocked(productsService.detail).mockResolvedValue(product(3))
    mocks.guestAdd.mockResolvedValue({ outcome: 'ok' })
    const user = userEvent.setup()
    renderDetail()

    await user.click(await screen.findByRole('button', { name: 'Agregar al carrito' }))
    expect(mocks.guestAdd).toHaveBeenCalledWith('variant-1', 'product-1', 'Remera', {}, 1)
  })

  it('permite ajustar la cantidad cuando todavía quedan unidades', async () => {
    vi.mocked(productsService.detail).mockResolvedValue(product(3))
    mocks.guestAdd.mockResolvedValue({ outcome: 'insufficient_stock', maxAvailable: 2 })
    const user = userEvent.setup()
    renderDetail()

    await user.click(await screen.findByRole('button', { name: 'Agregar al carrito' }))
    await user.click(await screen.findByRole('button', { name: 'Dejar en 2' }))
    expect(screen.getByLabelText('Cantidad', { selector: 'input' })).toHaveValue(2)
    expect(screen.getByRole('button', { name: 'Agregar al carrito' })).toBeEnabled()
  })

  it('selecciona una variante disponible cuando la primera está reservada', async () => {
    const data = product(2)
    data.variants = [
      { id: 'reserved', sku: 'S', attributes: { Talle: 'S' }, stockAvailable: 0, isLowStock: false, isOutOfStock: true },
      { id: 'available', sku: 'M', attributes: { Talle: 'M' }, stockAvailable: 2, isLowStock: true, isOutOfStock: false },
    ]
    vi.mocked(productsService.detail).mockResolvedValue(data)
    mocks.guestAdd.mockResolvedValue({ outcome: 'ok' })
    const user = userEvent.setup()
    renderDetail()

    expect(await screen.findByRole('button', { name: 'S' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Agregar al carrito' }))
    expect(mocks.guestAdd).toHaveBeenCalledWith('available', 'product-1', 'Remera', { Talle: 'M' }, 1)
  })

  it('vuelve a habilitar la compra si se libera el stock tras un rechazo', async () => {
    vi.mocked(productsService.detail).mockResolvedValueOnce(product(3)).mockResolvedValue(product(0))
    mocks.guestAdd.mockResolvedValue({ outcome: 'insufficient_stock', maxAvailable: 0 })
    const user = userEvent.setup()
    const client = renderDetail()

    await user.click(await screen.findByRole('button', { name: 'Agregar al carrito' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sin stock' })).toBeDisabled())
    act(() => client.setQueryData(['product', 'product-1'], product(3)))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Agregar al carrito' })).toBeEnabled())
  })

  it('actualiza la disponibilidad periódicamente al reservar y liberar stock', async () => {
    vi.useFakeTimers()
    focusManager.setFocused(true)
    vi.mocked(productsService.detail).mockResolvedValue(product(3))
    renderDetail()
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(screen.getByRole('button', { name: 'Agregar al carrito' })).toBeEnabled()

    vi.mocked(productsService.detail).mockResolvedValue(product(0))
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    expect(screen.getByRole('button', { name: 'Sin stock' })).toBeDisabled()

    vi.mocked(productsService.detail).mockResolvedValue(product(3))
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    expect(screen.getByRole('button', { name: 'Agregar al carrito' })).toBeEnabled()
  })

  it('impide agregar una cantidad que supera el nuevo stock y permite reducirla', async () => {
    vi.mocked(productsService.detail).mockResolvedValue(product(3))
    const user = userEvent.setup()
    const client = renderDetail()
    await user.click(await screen.findByRole('button', { name: 'Sumar uno' }))
    await user.click(screen.getByRole('button', { name: 'Sumar uno' }))

    act(() => client.setQueryData(['product', 'product-1'], product(1)))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Agregar al carrito' })).toBeDisabled())
    expect(screen.getByText(/reducí la cantidad/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Restar uno' }))
    await user.click(screen.getByRole('button', { name: 'Restar uno' }))
    expect(screen.getByLabelText('Cantidad', { selector: 'input' })).toHaveValue(1)
    expect(screen.getByRole('button', { name: 'Agregar al carrito' })).toBeEnabled()
  })
})
