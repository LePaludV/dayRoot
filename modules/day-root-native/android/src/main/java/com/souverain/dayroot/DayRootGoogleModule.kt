package com.souverain.dayroot

import android.app.Activity
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DayRootGoogleModule : Module() {
  private val requestCode = 41023
  private var pending: Promise? = null

  private fun fail(promise: Promise, error: Exception) {
    val code = (error as? ApiException)?.statusCode
    promise.reject("GOOGLE_AUTH", "Google Drive indisponible (code ${code ?: "inconnu"}). Vérifie le compte Google, les services Google Play et le client OAuth Android (package et SHA-1).", null)
  }

  override fun definition() = ModuleDefinition {
    Name("DayRootGoogle")
    AsyncFunction("authorize") { expiredToken: String?, promise: Promise ->
      val client = Identity.getAuthorizationClient(requireNotNull(appContext.reactContext))
      val request = AuthorizationRequest.builder()
        .setRequestedScopes(listOf(Scope("https://www.googleapis.com/auth/drive.file")))
        .build()
      fun authorize() {
        client.authorize(request).addOnSuccessListener { result ->
          if (!result.hasResolution()) {
            promise.resolve(result.accessToken)
          } else if (expiredToken != null) {
            // Un renouvellement silencieux ne doit jamais ouvrir d'écran.
            promise.resolve(null)
          } else {
            try {
              check(pending == null)
              val activity = requireNotNull(appContext.currentActivity)
              activity.startIntentSenderForResult(requireNotNull(result.pendingIntent).intentSender,
                requestCode, null, 0, 0, 0)
              pending = promise
            } catch (e: Exception) {
              fail(promise, e)
            }
          }
        }.addOnFailureListener { fail(promise, it) }
      }
      if (expiredToken == null) authorize()
      else client.clearToken(ClearTokenRequest.builder().setToken(expiredToken).build())
        .addOnSuccessListener { authorize() }.addOnFailureListener { fail(promise, it) }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != requestCode) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      if (payload.resultCode == Activity.RESULT_CANCELED && payload.data == null) {
        promise.resolve(null)
        return@OnActivityResult
      }
      try {
        val client = Identity.getAuthorizationClient(requireNotNull(appContext.reactContext))
        promise.resolve(client.getAuthorizationResultFromIntent(payload.data).accessToken)
      } catch (e: ApiException) {
        if (e.statusCode == 16) promise.resolve(null) else fail(promise, e)
      } catch (e: Exception) {
        fail(promise, e)
      }
    }
  }
}
