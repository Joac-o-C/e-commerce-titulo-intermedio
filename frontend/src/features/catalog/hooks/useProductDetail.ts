import { useQuery } from '@tanstack/react-query'
import { productsService } from '../../../services/products.service'
import { STOCK_REFRESH_INTERVAL } from '../../../lib/stock'

/** CU-09 Ver detalle de producto. */
export function useProductDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['product', id],
    queryFn: () => productsService.detail(id!),
    enabled: !!id,
    refetchInterval: STOCK_REFRESH_INTERVAL,
  })
}
