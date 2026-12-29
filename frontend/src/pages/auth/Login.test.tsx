import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '../../components/ui/Toaster'
import { authService } from '../../services/auth.service'
import { useToastStore } from '../../store/toast.store'
import { Login } from './Login'

vi.mock('../../features/cart/hooks/useCartMerge', () => ({
  useCartMerge: () => ({ conflicts: null, run: vi.fn(), confirm: vi.fn(), cancel: vi.fn() }),
}))

const lockedError = (retryAfterMinutes: number) => ({
  response: { status: 429, data: { code: 'ACCOUNT_LOCKED', retryAfterMinutes } },
})

beforeEach(() => useToastStore.setState({ toasts: [] }))

it('reintentar con la cuenta bloqueada deja un solo aviso, el último', async () => {
  const login = vi
    .spyOn(authService, 'login')
    .mockRejectedValueOnce(lockedError(12))
    .mockRejectedValueOnce(lockedError(11))
  render(
    <MemoryRouter>
      <Login />
      <Toaster />
    </MemoryRouter>,
  )
  const toaster = screen.getByRole('status')

  await userEvent.type(screen.getByLabelText('Email'), 'ana@correo.com')
  await userEvent.type(screen.getByLabelText('Contraseña'), 'Incorrecta1')
  await userEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }))
  await within(toaster).findByText(/en 12 minutos/)

  await userEvent.click(await screen.findByRole('button', { name: 'Iniciar sesión' }))
  await within(toaster).findByText(/en 11 minutos/)

  await waitFor(() => expect(login).toHaveBeenCalledTimes(2))
  expect(within(toaster).getAllByRole('button', { name: 'Cerrar aviso' })).toHaveLength(1)
})
