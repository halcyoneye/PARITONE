#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <windowsx.h>
#include <commctrl.h>
#include <delayimp.h>
#include <node_api.h>
#include <cstring>

static FARPROC WINAPI HostModule(unsigned int event, PDelayLoadInfo info) {
  if (event == dliNotePreLoadLibrary && _stricmp(info->szDll, "node.exe") == 0)
    return reinterpret_cast<FARPROC>(GetModuleHandleW(nullptr));
  return nullptr;
}
extern "C" const PfnDliHook __pfnDliNotifyHook2 = HostModule;

namespace {
constexpr UINT_PTR kCaption = 1;
constexpr UINT_PTR kContent = 2;
constexpr UINT kCaptionVisual = WM_APP + 0x2f7;
struct Caption {
  RECT rect{};
  bool pressed = false;
  bool hovered = false;
  unsigned hits = 0;
  unsigned ncMoves = 0;
  unsigned childHits = 0;
  unsigned childHooks = 0;
  unsigned downs = 0;
  unsigned ups = 0;
};

void Visual(HWND hwnd, const Caption& state) {
  PostMessageW(hwnd, kCaptionVisual, state.pressed ? 2 : state.hovered ? 1 : 0, 0);
}

void Hover(HWND hwnd, Caption& state, bool hovered) {
  if (state.hovered == hovered) return;
  state.hovered = hovered;
  if (hovered) {
    TRACKMOUSEEVENT track{sizeof(track), TME_LEAVE | TME_NONCLIENT, hwnd, 0};
    TrackMouseEvent(&track);
  }
  Visual(hwnd, state);
}

POINT PointFrom(LPARAM value) { return {GET_X_LPARAM(value), GET_Y_LPARAM(value)}; }
bool Inside(HWND hwnd, const Caption& state, POINT point) {
  return IsWindowEnabled(hwnd) && ScreenToClient(hwnd, &point) && PtInRect(&state.rect, point);
}

LRESULT CALLBACK CaptionProc(HWND hwnd, UINT msg, WPARAM w, LPARAM l, UINT_PTR id, DWORD_PTR data) {
  auto& state = *reinterpret_cast<Caption*>(data);
  switch (msg) {
    case WM_NCHITTEST: {
      if (!Inside(hwnd, state, PointFrom(l))) break;
      ++state.hits;
      const auto normal = DefSubclassProc(hwnd, msg, w, l);
      return normal >= HTLEFT && normal <= HTBOTTOMRIGHT ? normal : HTMAXBUTTON;
    }
    case WM_NCLBUTTONDOWN:
    case WM_NCLBUTTONDBLCLK:
      if (w == HTMAXBUTTON && Inside(hwnd, state, PointFrom(l))) {
        ++state.downs;
        state.pressed = true;
        SetCapture(hwnd);
        Visual(hwnd, state);
        return 0;
      }
      break;
    case WM_NCMOUSEMOVE:
      if (w == HTMAXBUTTON) ++state.ncMoves;
      Hover(hwnd, state, w == HTMAXBUTTON);
      break;
    case WM_NCMOUSELEAVE:
    case WM_MOUSEMOVE:
      Hover(hwnd, state, false);
      break;
    case WM_LBUTTONUP:
    case WM_NCLBUTTONUP:
      if (state.pressed) {
        ++state.ups;
        POINT point = PointFrom(l);
        if (msg == WM_LBUTTONUP) ClientToScreen(hwnd, &point);
        const bool activate = Inside(hwnd, state, point);
        state.pressed = false;
        if (GetCapture() == hwnd) ReleaseCapture();
        Visual(hwnd, state);
        if (activate) PostMessageW(hwnd, WM_SYSCOMMAND, IsZoomed(hwnd) ? SC_RESTORE : SC_MAXIMIZE, 0);
        return 0;
      }
      break;
    case WM_CAPTURECHANGED:
    case WM_CANCELMODE:
      if (state.pressed) { state.pressed = false; Visual(hwnd, state); }
      break;
    case WM_DPICHANGED:
      SetRectEmpty(&state.rect);
      Hover(hwnd, state, false);
      break;
    case WM_NCDESTROY:
      RemoveWindowSubclass(hwnd, CaptionProc, id);
      delete &state;
      break;
  }
  return DefSubclassProc(hwnd, msg, w, l);
}

// Chromium's input HWND is above the frame. Let the frame perform hit testing
// for the maximize rectangle, without changing client input anywhere else.
LRESULT CALLBACK ContentProc(HWND child, UINT msg, WPARAM w, LPARAM l, UINT_PTR id, DWORD_PTR data) {
  if (msg == WM_NCHITTEST) {
    const auto frame = reinterpret_cast<HWND>(data);
    DWORD_PTR value = 0;
    if (GetWindowSubclass(frame, CaptionProc, kCaption, &value)) {
      auto& state = *reinterpret_cast<Caption*>(value);
      if (Inside(frame, state, PointFrom(l))) {
        ++state.childHits;
        return HTTRANSPARENT;
      }
    }
  } else if (msg == WM_NCDESTROY) {
    RemoveWindowSubclass(child, ContentProc, id);
  }
  return DefSubclassProc(child, msg, w, l);
}

BOOL CALLBACK HookContent(HWND child, LPARAM data) {
  const auto frame = reinterpret_cast<HWND>(data);
  if (GetWindowThreadProcessId(child, nullptr) != GetCurrentThreadId()) return TRUE;
  wchar_t name[128]{};
  GetClassNameW(child, name, ARRAYSIZE(name));
  if (lstrcmpW(name, L"Chrome_RenderWidgetHostHWND") != 0) return TRUE;
  DWORD_PTR previous = 0;
  if (!GetWindowSubclass(child, ContentProc, kContent, &previous) &&
      SetWindowSubclass(child, ContentProc, kContent, reinterpret_cast<DWORD_PTR>(frame))) {
    DWORD_PTR value = 0;
    if (GetWindowSubclass(frame, CaptionProc, kCaption, &value))
      ++reinterpret_cast<Caption*>(value)->childHooks;
  }
  return TRUE;
}

HWND Handle(napi_env env, napi_value arg) {
  void* bytes = nullptr;
  size_t size = 0;
  HWND hwnd = nullptr;
  if (napi_get_buffer_info(env, arg, &bytes, &size) == napi_ok && size == sizeof(hwnd))
    std::memcpy(&hwnd, bytes, sizeof(hwnd));
  return hwnd && GetWindowThreadProcessId(hwnd, nullptr) == GetCurrentThreadId() ? hwnd : nullptr;
}

napi_value Configure(napi_env env, napi_callback_info info) {
  size_t count = 5;
  napi_value args[5];
  napi_get_cb_info(env, info, &count, args, nullptr, nullptr);
  const auto hwnd = count == 5 ? Handle(env, args[0]) : nullptr;
  int32_t values[4]{};
  bool ok = hwnd != nullptr;
  for (size_t i = 0; ok && i < 4; ++i) ok = napi_get_value_int32(env, args[i+1], &values[i]) == napi_ok;
  if (ok) {
    DWORD_PTR data = 0;
    if (!GetWindowSubclass(hwnd, CaptionProc, kCaption, &data)) {
      auto* state = new Caption();
      ok = SetWindowSubclass(hwnd, CaptionProc, kCaption, reinterpret_cast<DWORD_PTR>(state)) != FALSE;
      if (!ok) delete state;
      else data = reinterpret_cast<DWORD_PTR>(state);
    }
    if (ok) {
      auto& state = *reinterpret_cast<Caption*>(data);
      state.rect = {values[0], values[1], values[2], values[3]};
      if (!IsRectEmpty(&state.rect)) {
        EnumChildWindows(hwnd, HookContent, reinterpret_cast<LPARAM>(hwnd));
      } else {
        if (state.pressed && GetCapture() == hwnd) ReleaseCapture();
        Hover(hwnd, state, false);
      }
    }
  }
  napi_value result;
  napi_get_boolean(env, ok, &result);
  return result;
}

napi_value Diagnose(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value arg, output;
  napi_get_cb_info(env, info, &count, &arg, nullptr, nullptr);
  napi_create_object(env, &output);
  const HWND hwnd = count == 1 ? Handle(env, arg) : nullptr;
  DWORD_PTR data = 0;
  if (!hwnd || !GetWindowSubclass(hwnd, CaptionProc, kCaption, &data)) return output;
  auto& state = *reinterpret_cast<Caption*>(data);
  POINT point{};
  GetCursorPos(&point);
  const HWND under = WindowFromPoint(point);
  const bool onWindow = under && GetAncestor(under, GA_ROOT) == hwnd;
  ScreenToClient(hwnd, &point);
  const auto field = [&](const char* key, int value) {
    napi_value v;
    napi_create_int32(env, value, &v);
    napi_set_named_property(env, output, key, v);
  };
  field("hits", state.hits);
  field("ncMoves", state.ncMoves);
  field("childHits", state.childHits);
  field("childHooks", state.childHooks);
  field("downs", state.downs);
  field("ups", state.ups);
  field("cursorAtButton", onWindow && PtInRect(&state.rect, point));
  field("cursorOnChild", onWindow && under != hwnd);
  field("hasMaximizeBox", (GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_MAXIMIZEBOX) != 0);
  return output;
}
}

NAPI_MODULE_INIT() {
  napi_property_descriptor methods[]{
    {"setRect", nullptr, Configure, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"diagnose", nullptr, Diagnose, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, 2, methods);
  return exports;
}
