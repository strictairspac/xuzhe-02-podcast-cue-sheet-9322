import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { Tone } from './core/types'
import ButtonControl from '@mui/material/Button'
import Chip from '@mui/material/Chip'

const classes = (primary: boolean, existing?: string) => ['app-button', primary ? 'primary' : 'secondary', existing ?? ''].join(' ')
type ButtonProps = Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'onClick' | 'disabled' | 'aria-label' | 'className'> & {
  primary?: boolean
  children: ReactNode
}

export function Button({ primary = false, className, children, ...props }: ButtonProps) {
  return <ButtonControl {...props} variant={primary ? "contained" : "outlined"} className={classes(primary, className)}>{children}</ButtonControl>
}

export function StatusPill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <Chip size="small" className={"pill " + tone} label={children} />
}

export function LibraryRoot({ children }: { children: ReactNode }) {
  return <>{children}</>
}
