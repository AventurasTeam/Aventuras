import type { CatalogFailure } from '@/lib/ai'
import { t } from '@/lib/i18n'

import type {
  CustomHeadersFault,
  ProviderDraftFault,
  ProviderDraftField,
} from './provider-card-draft'

export function providerFaultReason(fault: ProviderDraftFault): string {
  switch (fault.field) {
    case 'displayName':
      return t('settings:providers.draft.faults.blankName')
    case 'apiKey':
      return t('settings:providers.draft.faults.unsendableKey')
    case 'endpoint':
      return fault.kind === 'required'
        ? t('settings:providers.draft.faults.endpointRequired')
        : t('settings:providers.draft.faults.endpointNotUrl')
    case 'customHeaders':
      return headersFaultReason(fault)
  }
}

function headersFaultReason(fault: CustomHeadersFault): string {
  switch (fault.kind) {
    case 'invalid-json':
      return t('settings:providers.draft.faults.headers.invalidJson')
    case 'not-object':
      return t('settings:providers.draft.faults.headers.notObject')
    case 'non-string-value':
      return t('settings:providers.draft.faults.headers.nonStringValue', { name: fault.name })
    case 'blank-name':
      return t('settings:providers.draft.faults.headers.blankName')
    case 'not-token':
      return t('settings:providers.draft.faults.headers.notToken', { name: fault.name })
    case 'dropped-name':
      return t('settings:providers.draft.faults.headers.droppedName', { name: fault.name })
    case 'reserved-name':
      return t('settings:providers.draft.faults.headers.reservedName', { name: fault.name })
    case 'duplicate-name':
      return t('settings:providers.draft.faults.headers.duplicateName', { name: fault.name })
    case 'unsendable-value':
      return t('settings:providers.draft.faults.headers.unsendableValue', { name: fault.name })
  }
}

/** A dirty field as the save bar lists it: `Anthropic: API key`. */
export function providerFieldLabel(field: ProviderDraftField, providerName: string): string {
  return t('settings:providers.draft.dirtyField', {
    provider: providerName,
    field: t(`settings:providers.draft.fields.${field}`),
  })
}

export function refreshFailureText(failure: CatalogFailure): string {
  switch (failure.kind) {
    case 'auth':
      return t('settings:providers.card.refresh.failed.auth')
    case 'http':
      return t('settings:providers.card.refresh.failed.http', { status: failure.status })
    case 'network':
      return t('settings:providers.card.refresh.failed.network')
    case 'timeout':
      return t('settings:providers.card.refresh.failed.timeout')
  }
}
