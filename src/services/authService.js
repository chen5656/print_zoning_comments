import IdentityManager from '@arcgis/core/identity/IdentityManager'
import OAuthInfo from '@arcgis/core/identity/OAuthInfo'

let registered = false

function normalizeUrl(portalUrl) {
  return (portalUrl || 'https://www.arcgis.com').replace(/\/+$/, '')
}

export function configureOAuth({ portalUrl, clientId, popup = true, popupCallbackUrl }) {
  if (!clientId || registered) {
    return
  }

  const normalizedPortal = normalizeUrl(portalUrl)

  const info = new OAuthInfo({
    appId: clientId,
    portalUrl: normalizedPortal,
    popup,
    popupCallbackUrl,
  })

  IdentityManager.registerOAuthInfos([info])
  registered = true
}

export async function checkExistingSignIn(portalUrl) {
  const normalizedPortal = normalizeUrl(portalUrl)
  const sharingUrl = `${normalizedPortal}/sharing`

  try {
    const credential = await IdentityManager.checkSignInStatus(sharingUrl)
    return credential
  } catch (error) {
    if (error?.name === 'arcgisonline.IdentityManagerError') {
      return null
    }
    console.error(error)
    throw error
  }
}

export function signIn(portalUrl) {
  const normalizedPortal = normalizeUrl(portalUrl)
  const sharingUrl = `${normalizedPortal}/sharing`
  return IdentityManager.getCredential(sharingUrl)
}

export function signOut() {
  IdentityManager.destroyCredentials()
  IdentityManager.destroySessionCookies()
  registered = false
}
