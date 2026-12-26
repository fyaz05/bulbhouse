package org.bulbhouse.app

import android.content.Context
import android.content.pm.ActivityInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/** What only Android can do for the page. The page's side of it is src/lib/phone.ts and phoneLife in src/lib/native.ts. */
class MainActivity : TauriActivity() {
  private var page: WebView? = null
  @Volatile private var edges = "0,0,0,0,0"
  private val connections by lazy { getSystemService(ConnectivityManager::class.java) }
  /** Without it, Wi-Fi saves power by dropping what lights call out to everyone. */
  private val everyone by lazy { applicationContext.getSystemService(WifiManager::class.java).createMulticastLock("bulbhouse").apply { setReferenceCounted(false) } }

  /**
   * Lights are on the Wi-Fi, but Android sends everything over mobile data when the Wi-Fi has no internet. So the app
   * holds on to the Wi-Fi. Sockets stay with the network they were opened on: the page opens new ones.
   */
  private val wifi = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) = use(network)
    override fun onLost(network: Network) { if (network == connections.boundNetworkForProcess) use(null) }
    private fun use(network: Network?) { connections.bindProcessToNetwork(network); tell("bulbhouse:network", "") }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    // sideways, a phone has no room for the house above the timeline; a tablet does
    if (resources.configuration.smallestScreenWidthDp < 600) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT
    super.onCreate(savedInstanceState)
    connections.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), wifi)
  }
  override fun onDestroy() { connections.unregisterNetworkCallback(wifi); page = null; super.onDestroy() }
  override fun onStart() { super.onStart(); everyone.acquire() }
  override fun onStop() { everyone.release(); super.onStop() }

  /** Called before the page loads. */
  override fun onWebViewCreate(webView: WebView) {
    page = webView
    webView.addJavascriptInterface(Phone(), "BulbhousePhone")
    ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      // the page makes room for the bars itself, so its sky runs on beneath them; the keyboard makes the page shorter
      (view.layoutParams as? android.view.ViewGroup.MarginLayoutParams)?.let { if (it.bottomMargin != keyboard) { it.bottomMargin = keyboard; view.layoutParams = it } }
      val density = resources.displayMetrics.density
      edges = listOf(bars.top, bars.right, if (keyboard > 0) 0 else bars.bottom, bars.left, keyboard).joinToString(",") { (it / density).toString() }
      tell("bulbhouse:edges", edges)
      WindowInsetsCompat.CONSUMED
    }
  }

  private fun tell(event: String, detail: String) = runOnUiThread { page?.evaluateJavascript("dispatchEvent(new CustomEvent('$event', { detail: '$detail' }))", null) }

  /** The page sees this as window.BulbhousePhone. Its calls arrive on another thread. */
  inner class Phone {
    @JavascriptInterface fun edges(): String = edges
    /** The clock and the battery sit on the page's own colour: dark signs on a light page, light ones on a dark page. */
    @JavascriptInterface fun bars(light: Boolean) = runOnUiThread { WindowCompat.getInsetsController(window, window.decorView).apply { isAppearanceLightStatusBars = light; isAppearanceLightNavigationBars = false } }
    /** To the home screen. The app stays as it is, for as long as Android has room for it. */
    @JavascriptInterface fun leave() = runOnUiThread { moveTaskToBack(true) }
  }
}
