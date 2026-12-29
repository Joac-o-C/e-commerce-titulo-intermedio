import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { z } from 'zod'
import { authService } from '../../services/auth.service'
import { useAuthStore } from '../../store/auth.store'
import { useCartMerge } from '../../features/cart/hooks/useCartMerge'
import { MergeCartModal } from '../../features/cart/components/MergeCartModal'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { SubmitButton } from '../../components/ui/SubmitButton'
import { TextField } from '../../components/ui/TextField'
import { PasswordField } from '../../components/ui/PasswordField'
import { useToastStore } from '../../store/toast.store'
import { loginErrorMessage } from './login-error'

const schema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(1, 'Requerido'),
})

type FormValues = z.infer<typeof schema>

/** CU-06 Iniciar sesión. */
export function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  // CU-03 (flujo 2b): ProtectedRoute deja acá la ruta a la que se quería
  // entrar (p. ej. /checkout); sin eso, se vuelve a la home.
  const returnTo = (location.state as { from?: string } | null)?.from ?? '/'
  const setSession = useAuthStore((state) => state.setSession)
  const [serverError, setServerError] = useState<string | null>(null)
  const showToast = useToastStore((s) => s.show)
  // CU-06 (fusión del carrito de invitado): preview + confirmación en un
  // solo modal si hay conflictos; si no hay ninguno, se fusiona directo.
  const cartMerge = useCartMerge()

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  const onSubmit = async (values: FormValues) => {
    setServerError(null)
    let accessToken: string
    try {
      ;({ accessToken } = await authService.login(values.email, values.password))
    } catch (err: unknown) {
      // CU-06 (flujos 5a/6a/7a/7b): mensaje genérico salvo el bloqueo
      // temporal, que además se avisa con un toast.
      const { message, locked } = loginErrorMessage(err)
      if (locked) showToast(message, 'warning', undefined, 'login-locked')
      setServerError(message)
      return
    }

    // La sesión ya quedó establecida acá: un problema de red al fusionar el
    // carrito de invitado (best-effort) nunca debe leerse como "no pudimos
    // iniciar sesión" — el login ya fue exitoso.
    setSession(accessToken)
    try {
      const hasConflicts = await cartMerge.run()
      if (!hasConflicts) navigate(returnTo)
    } catch {
      navigate(returnTo)
    }
  }

  return (
    <main className="flex justify-center px-4 py-12 sm:py-16">
      <form
        onSubmit={handleSubmit(onSubmit)}
        aria-busy={isSubmitting}
        className="w-full max-w-sm overflow-hidden rounded-lg bg-white shadow"
      >
        {/* isSubmitting cubre el login y la fusión del carrito: onSubmit los espera a ambos. */}
        <ProgressBar active={isSubmitting} />
        <fieldset disabled={isSubmitting} className="space-y-4 p-6">
          <h1 className="text-xl font-semibold text-neutral-800">Iniciar sesión</h1>

          <TextField
            {...register('email')}
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="nombre@correo.com"
            error={errors.email?.message}
          />

          <PasswordField
            {...register('password')}
            label="Contraseña"
            autoComplete="current-password"
            error={errors.password?.message}
          />

          {serverError && (
            <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {serverError}
            </p>
          )}

          <SubmitButton loading={isSubmitting} loadingLabel="Iniciando sesión…">
            Iniciar sesión
          </SubmitButton>

          <div className="flex justify-between text-sm text-neutral-600">
            <Link to="/register" className="underline">Crear cuenta</Link>
            <Link to="/forgot-password" className="underline">Olvidé mi contraseña</Link>
          </div>
        </fieldset>
      </form>

      {cartMerge.conflicts && (
        <MergeCartModal
          conflicts={cartMerge.conflicts}
          onConfirm={async (accepted) => {
            // Ya iniciamos sesión: si falla la fusión, no dejamos al
            // usuario trabado en el modal — sigue a la home igual.
            try {
              await cartMerge.confirm(accepted)
            } finally {
              navigate(returnTo)
            }
          }}
          onCancel={() => {
            cartMerge.cancel()
            navigate(returnTo)
          }}
        />
      )}
    </main>
  )
}
