import type { ButtonHTMLAttributes } from 'react'
import { Loader2 } from 'lucide-react'

type Variant = 'primary' | 'outline' | 'soft' | 'ghost'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-green-600 text-white hover:bg-green-700',
  outline: 'border border-green-600 text-green-700 hover:bg-green-50',
  soft: 'bg-green-50 text-slate-800 hover:bg-green-100',
  ghost: 'text-slate-600 hover:bg-slate-100',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  loading?: boolean
  rounded?: boolean
}

export function Button({ variant = 'primary', loading, rounded, className = '', children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
        rounded ? 'rounded-full' : 'rounded-lg'
      } ${VARIANTS[variant]} ${className}`}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}
