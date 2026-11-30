import { useQuery } from '@tanstack/react-query'
import { cartService } from '../../../services/cart.service'
import { useAuthStore } from '../../../store/auth.store'
import { STOCK_REFRESH_INTERVAL } from '../../../lib/stock'

/** CU-11 Modificar o quitar ítem del carrito (vista), sólo Cliente autenticado. */
export function useCart(refreshStock = false) {
  const status = useAuthStore((s) => s.status)
  return useQuery({
    queryKey: ['cart'],
    queryFn: () => cartService.get(),
    enabled: status === 'authenticated',
    refetchInterval: refreshStock ? STOCK_REFRESH_INTERVAL : false,
  })
}
