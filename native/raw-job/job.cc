#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <delayimp.h>
#include <node_api.h>
#include <cstring>
#include <initializer_list>
#include <cstdio>

static FARPROC WINAPI HostModule(unsigned int event, PDelayLoadInfo info) {
  if (event == dliNotePreLoadLibrary && _stricmp(info->szDll, "node.exe") == 0)
    return reinterpret_cast<FARPROC>(GetModuleHandleW(nullptr));
  return nullptr;
}
extern "C" const PfnDliHook __pfnDliNotifyHook2 = HostModule;

namespace {
struct Job { HANDLE handle; };
void Release(Job* j) { if (j->handle) { CloseHandle(j->handle); j->handle = nullptr; } }
void Finalize(napi_env, void* value, void*) { auto j = static_cast<Job*>(value); Release(j); delete j; }
napi_value Error(napi_env env, const char* op) {
  char text[128]; snprintf(text, sizeof(text), "RAW job: %s (%lu)", op, GetLastError());
  napi_throw_error(env, "RAW_COMPONENT", text); return nullptr;
}
napi_value Arg(napi_env env, napi_callback_info info) {
  size_t count = 1; napi_value arg = nullptr; napi_get_cb_info(env, info, &count, &arg, nullptr, nullptr); return arg;
}
bool Name(napi_env env, napi_callback_info info, char (&name)[100]) {
  auto arg = Arg(env, info); size_t len = 0;
  if (!arg || napi_get_value_string_utf8(env,arg,name,sizeof(name),&len)!=napi_ok) return false;
  for (const char* prefix : {"Local\\PARITONE-RAW-", "Local\\PARITONE-FILM-"}) {
    size_t n = strlen(prefix);
    if (len == n+36 && strncmp(name,prefix,n)==0 && strspn(name+n,"0123456789abcdef-")==36) return true;
  }
  return false;
}
// Only the main process holds a persistent handle. The utility joins itself
// before running JS work; helpers then inherit membership without PID lookup.
napi_value Create(napi_env env, napi_callback_info info) {
  char name[100]; if (!Name(env, info, name)) return Error(env,"invalid name");
  HANDLE h = CreateJobObjectA(nullptr, name); if (!h) return Error(env,"create");
  if (GetLastError() == ERROR_ALREADY_EXISTS) { CloseHandle(h); return Error(env,"collision"); }
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if (!SetInformationJobObject(h, JobObjectExtendedLimitInformation, &limits, sizeof(limits))) {
    CloseHandle(h); return Error(env,"configure");
  }
  auto j = new Job{h}; napi_value out;
  if (napi_create_external(env, j, Finalize, nullptr, &out) != napi_ok) { Finalize(env,j,nullptr); return Error(env,"wrap"); }
  return out;
}
napi_value Join(napi_env env, napi_callback_info info) {
  char name[100]; if (!Name(env, info, name)) return Error(env,"invalid name");
  HANDLE h = OpenJobObjectA(JOB_OBJECT_ASSIGN_PROCESS, FALSE, name); if (!h) return Error(env,"open");
  BOOL ok = AssignProcessToJobObject(h, GetCurrentProcess()); DWORD err = GetLastError(); CloseHandle(h);
  if (!ok) { SetLastError(err); return Error(env,"join"); } return nullptr;
}
Job* Unwrap(napi_env env, napi_callback_info info) {
  auto arg = Arg(env,info); void* ptr = nullptr;
  if (!arg || napi_get_value_external(env,arg,&ptr) != napi_ok) return nullptr;
  return static_cast<Job*>(ptr);
}
napi_value Active(napi_env env, napi_callback_info info) {
  auto j=Unwrap(env,info); JOBOBJECT_BASIC_ACCOUNTING_INFORMATION stats{};
  if (!j || !QueryInformationJobObject(j->handle, JobObjectBasicAccountingInformation,&stats,sizeof(stats),nullptr)) return Error(env,"query");
  napi_value n; napi_create_uint32(env,stats.ActiveProcesses,&n); return n;
}
napi_value Stop(napi_env env, napi_callback_info info) {
  auto j=Unwrap(env,info); if (!j || !TerminateJobObject(j->handle,1)) return Error(env,"terminate"); return nullptr;
}
napi_value Close(napi_env env, napi_callback_info info) {
  auto j=Unwrap(env,info); if (j) Release(j); return nullptr;
}
}
NAPI_MODULE_INIT() {
  napi_property_descriptor methods[]{
    {"create",nullptr,Create}, {"join",nullptr,Join}, {"active",nullptr,Active},
    {"terminate",nullptr,Stop}, {"close",nullptr,Close}
  };
  napi_define_properties(env,exports,5,methods); return exports;
}
