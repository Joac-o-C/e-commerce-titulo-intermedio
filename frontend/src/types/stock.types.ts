/** Los que el Administrador puede cargar a mano (CU-18). */
export type ManualStockMovementType = 'reposicion' | 'ajuste' | 'merma' | 'devolucion'
/** `venta` lo genera el sistema al acreditarse un pago (CU-05); sólo aparece en el historial. */
export type StockMovementType = ManualStockMovementType | 'venta'

/** CU-18: fila de variante en el panel de stock. */
export interface StockItem {
  variantId: string
  sku: string
  attributes: Record<string, string>
  productId: string
  productName: string
  stockTotal: number
  stockReserved: number
  stockAvailable: number
  lowStockThreshold: number
  /** Umbral crudo del producto (null si no tiene override y usa el default global). */
  productLowStockThreshold: number | null
  isLowStock: boolean
  isOutOfStock: boolean
}

export interface StockListPage {
  items: StockItem[]
  /** Puede ser menor a la pedida si esa página ya no existe. */
  page: number
  total: number
  totalPages: number
}

export interface AdjustStockInput {
  type: ManualStockMovementType
  quantity: number
  reason: string
}

export interface StockMovementRecord {
  id: string
  type: StockMovementType
  quantity: number
  resultingStockTotal: number
  reason: string | null
  createdAt: string
  actor: { id: string; firstName: string; lastName: string } | null
}
