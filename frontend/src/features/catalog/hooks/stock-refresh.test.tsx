import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProducts } from './useProducts'
import { useCart } from '../../cart/hooks/useCart'
import { useGuestCartView } from '../../cart/hooks/useGuestCartView'
import { productsService } from '../../../services/products.service'
import { cartService } from '../../../services/cart.service'
import type { ProductDetail, ProductListPage } from '../../../types/product.types'
import type { Cart } from '../../../types/cart.types'

const mocks = vi.hoisted(() => ({ status: 'unauthenticated', items: [{ variantId: 'variant', productId: 'product', quantity: 1 }] }))
vi.mock('../../../services/products.service', () => ({ productsService: { list: vi.fn(), detail: vi.fn() } }))
vi.mock('../../../services/cart.service', () => ({ cartService: { get: vi.fn() } }))
vi.mock('../../../store/auth.store', () => ({ useAuthStore: (selector: (state: { status: string }) => unknown) => selector({ status: mocks.status }) }))
vi.mock('../../../store/cart.store', () => ({ useGuestCartStore: (selector: (state: { items: typeof mocks.items }) => unknown) => selector({ items: mocks.items }) }))

const product = (available: number) => ({
  id: 'product', price: '100', variants: [{ id: 'variant', stockAvailable: available, isOutOfStock: available === 0 }],
}) as ProductDetail
const catalog = (available: number) => ({ items: [{ id: 'product', stockAvailable: available, isOutOfStock: available === 0 }], hasMore: false, total: 1 }) as ProductListPage
const cart = (available: number) => ({ items: [{ id: 'item', stockAvailable: available, isOutOfStock: available === 0 }], totalItems: 1, totalAmount: '100' }) as Cart

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe('actualización de disponibilidad', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetAllMocks()
    focusManager.setFocused(true)
    mocks.status = 'unauthenticated'
  })

  afterEach(() => {
    focusManager.setFocused(undefined)
    vi.useRealTimers()
  })

  it('actualiza el catálogo abierto cuando se reserva y se libera el stock', async () => {
    vi.mocked(productsService.list).mockResolvedValue(catalog(1))
    const { result } = renderHook(() => useProducts({}), { wrapper: wrapper() })
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(result.current.data?.pages[0].items[0].isOutOfStock).toBe(false)
    vi.mocked(productsService.list).mockResolvedValue(catalog(0))
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    expect(result.current.data?.pages[0].items[0].isOutOfStock).toBe(true)
    vi.mocked(productsService.list).mockResolvedValue(catalog(1))
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    expect(result.current.data?.pages[0].items[0].isOutOfStock).toBe(false)
  })

  it('actualiza el stock del carrito autenticado abierto', async () => {
    mocks.status = 'authenticated'
    vi.mocked(cartService.get).mockResolvedValue(cart(1))
    const { result } = renderHook(() => useCart(true), { wrapper: wrapper() })
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(result.current.data?.items[0].isOutOfStock).toBe(false)
    vi.mocked(cartService.get).mockResolvedValue(cart(0))
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    expect(result.current.data?.items[0].isOutOfStock).toBe(true)
    vi.mocked(cartService.get).mockResolvedValue(cart(1))
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    expect(result.current.data?.items[0].isOutOfStock).toBe(false)
  })

  it('actualiza el stock del carrito de visitante abierto', async () => {
    vi.mocked(productsService.detail).mockResolvedValue(product(1))
    const { result } = renderHook(() => useGuestCartView(), { wrapper: wrapper() })
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(result.current.view[0].isOutOfStock).toBe(false)
    vi.mocked(productsService.detail).mockResolvedValue(product(0))
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    expect(result.current.view[0].isOutOfStock).toBe(true)
    vi.mocked(productsService.detail).mockResolvedValue(product(1))
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    expect(result.current.view[0].isOutOfStock).toBe(false)
  })

  it('no consulta periódicamente el carrito usado por el encabezado', async () => {
    mocks.status = 'authenticated'
    vi.mocked(cartService.get).mockResolvedValue(cart(1))
    renderHook(() => useCart(), { wrapper: wrapper() })
    await act(async () => { await vi.advanceTimersByTimeAsync(30_100) })
    expect(cartService.get).toHaveBeenCalledTimes(1)
  })

  it('no consulta el carrito de visitante cuando está deshabilitado', async () => {
    renderHook(() => useGuestCartView(false), { wrapper: wrapper() })
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    expect(productsService.detail).not.toHaveBeenCalled()
  })
})
