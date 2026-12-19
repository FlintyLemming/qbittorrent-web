import type { ParentProps } from 'solid-js'
import { BrandLogo } from '~/shell/BrandLogo'

/** Light grey-blue page with a centred white card, shared by login and init. */
export function AuthCard(props: ParentProps<{ title: string; siteTitle: string }>) {
  return (
    <div class="auth-page">
      <div class="auth-card">
        <div class="auth-brand">
          <BrandLogo />
          <span>{props.siteTitle}</span>
        </div>
        <h1 class="auth-title">{props.title}</h1>
        {props.children}
      </div>
    </div>
  )
}
