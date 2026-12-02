// PARITONE's process boundary around the unmodified LibRaw library.
// MIT. LibRaw is distributed separately under its original dual licenses.
#include "libraw/libraw.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <string>

static std::string quoted(const char *s) {
  std::ostringstream out; out << '"';
  for (const unsigned char *p=(const unsigned char *)s; *p; ++p) {
    if (*p=='"'||*p=='\\') out << '\\' << *p;
    else if (*p>=32 && *p<127) out << *p;
    else { const char *hex="0123456789abcdef"; out << "\\u00" << hex[*p>>4] << hex[*p&15]; }
  }
  out << '"'; return out.str();
}
static void checked(int code) {
  if (code!=LIBRAW_SUCCESS) throw std::runtime_error(std::string("RAW_DECODE: ")+libraw_strerror(code));
}
static double number(const wchar_t *s, double lo, double hi) {
  size_t end; const std::wstring text(s); double v=std::stod(text,&end);
  if (end!=text.size()||!std::isfinite(v)||v<lo||v>hi) throw std::runtime_error("RAW_SETTINGS: invalid numeric argument");
  return v;
}
static uint16_t srgb(double linear) {
  linear=std::clamp(linear,0.0,1.0);
  return (uint16_t)std::lround(65535.0*(linear<=0.0031308?12.92*linear:1.055*std::pow(linear,1.0/2.4)-0.055));
}
int wmain(int argc, wchar_t **argv) {
  try {
    if (argc!=10) throw std::runtime_error("RAW_PROTOCOL: expected input, output, WB and six numeric arguments");
    const std::wstring wb(argv[3]);
    if (wb!=L"as-shot"&&wb!=L"auto") throw std::runtime_error("RAW_SETTINGS: invalid WB");
    const double warmth=number(argv[4],-100,100)/100, tint=number(argv[5],-100,100)/100;
    const double exposure=number(argv[6],-5,5), highlights=number(argv[7],-100,100)/100, shadows=number(argv[8],-100,100)/100;
    const uint64_t budget=(uint64_t)number(argv[9],1,2147483648.0);
    if (std::filesystem::file_size(argv[1])>512ull*1024*1024) throw std::runtime_error("RAW_LIMIT: file exceeds 512 MiB");
    auto raw=std::make_unique<LibRaw>();
    raw->imgdata.rawparams.max_raw_memory_mb=(unsigned)std::max<uint64_t>(1,budget/(1024*1024));
    const int opened=raw->open_file(argv[1]);
    if (opened==LIBRAW_FILE_UNSUPPORTED) {std::cout << "{\"isRaw\":false}" << std::endl; return 0;}
    checked(opened);
    if (!raw->imgdata.idata.raw_count) {std::cout << "{\"isRaw\":false}" << std::endl; return 0;}
    const auto &size=raw->imgdata.sizes;
    const uint64_t area=(uint64_t)size.raw_width*size.raw_height;
    if (!area || area>100000000 || area*64>budget) throw std::runtime_error("RAW_LIMIT: insufficient memory for full development");
    double matrix=0; for (auto &row:raw->imgdata.color.cam_xyz) for (float f:row) {
      if (!std::isfinite(f)) throw std::runtime_error("RAW_COLOR_UNSUPPORTED: nonfinite camera matrix"); matrix+=std::abs(f);
    }
    // LibRaw carries some DNG matrices here without copying the parsedfields bit.
    for (const auto &dng:raw->imgdata.color.dng_color)
      for (const auto &row:dng.colormatrix) for (float f:row) {
        if (!std::isfinite(f)) throw std::runtime_error("RAW_COLOR_UNSUPPORTED: nonfinite DNG matrix"); matrix+=std::abs(f);
      }
    for (const auto &row:raw->imgdata.color.cmatrix) for (float f:row) {
      if (!std::isfinite(f)) throw std::runtime_error("RAW_COLOR_UNSUPPORTED: nonfinite camera matrix"); matrix+=std::abs(f);
    }
    if (raw->imgdata.idata.colors>1 && matrix<1e-8) throw std::runtime_error("RAW_COLOR_UNSUPPORTED: no measured camera matrix");
    const bool asShot=raw->imgdata.color.cam_mul[0]>0 && raw->imgdata.color.cam_mul[1]>0 && raw->imgdata.color.cam_mul[2]>0;
    auto &p=raw->imgdata.params;
    p.output_color=1; p.output_bps=16; p.gamm[0]=1; p.gamm[1]=1;
    p.no_auto_bright=1; p.bright=(float)std::exp2(exposure); p.use_camera_matrix=1;
    p.use_camera_wb=(wb==L"as-shot"&&asShot)?1:0; p.use_auto_wb=!p.use_camera_wb;
    p.user_qual=3; p.half_size=0; p.four_color_rgb=0;
    checked(raw->unpack());
    if (raw->error_count()) throw std::runtime_error("RAW_DECODE: damaged sensor payload");
    checked(raw->dcraw_process());
    double gains[4];
    const double offsets[4]={1+0.35*warmth,1-0.25*tint,1-0.35*warmth,1-0.25*tint};
    for (int c=0;c<4;c++) {
      const float base=raw->imgdata.color.pre_mul[c];
      gains[c]=(base>0?base:raw->imgdata.color.pre_mul[1])*offsets[c];
      if (!std::isfinite(gains[c])||gains[c]<=0) throw std::runtime_error("RAW_COLOR_UNSUPPORTED: invalid resolved WB");
    }
    if (warmth!=0 || tint!=0) {
      raw->free_image();
      p.use_camera_wb=0; p.use_auto_wb=0;
      for (int c=0;c<4;c++) p.user_mul[c]=(float)gains[c];
      checked(raw->dcraw_process());
    }
    int error=0;
    std::unique_ptr<libraw_processed_image_t,void(*)(libraw_processed_image_t*)> image(raw->dcraw_make_mem_image(&error),LibRaw::dcraw_clear_mem);
    checked(error);
    if (!image || image->type!=LIBRAW_IMAGE_BITMAP || image->bits!=16 || image->colors!=3 || image->data_size!=(uint64_t)image->width*image->height*6)
      throw std::runtime_error("RAW_PROTOCOL: invalid developed surface");
    std::ofstream output(std::filesystem::path(argv[2]),std::ios::binary);
    if (!output) throw std::runtime_error("RAW_IO: cannot create output");
    const uint16_t *pixels=(const uint16_t *)image->data;
    for (uint64_t i=0;i<(uint64_t)image->width*image->height;i++) {
      double r=pixels[i*3]/65535.0,g=pixels[i*3+1]/65535.0,b=pixels[i*3+2]/65535.0;
      const double y=0.2126*r+0.7152*g+0.0722*b;
      // Smooth global luminance gains in linear light; no spatial masks enter a Cube.
      const double gain=std::exp2(shadows*1.5*std::pow(1-y,4)+highlights*1.5*y*y);
      const uint16_t rgb[3]={srgb(r*gain),srgb(g*gain),srgb(b*gain)};
      output.write((const char *)rgb,6);
    }
    output.close(); if (!output) throw std::runtime_error("RAW_IO: incomplete output");
    const double minimum=std::min({gains[0],gains[1],gains[2]});
    std::cout << "{\"isRaw\":true,\"backend\":\"libraw\",\"version\":" << quoted(LibRaw::version())
      << ",\"make\":" << quoted(raw->imgdata.idata.make) << ",\"model\":" << quoted(raw->imgdata.idata.model)
      << ",\"width\":" << image->width << ",\"height\":" << image->height
      << ",\"sensorWidth\":" << size.raw_width << ",\"sensorHeight\":" << size.raw_height
      << ",\"sourceFlip\":" << size.flip << ",\"hasCalibration\":true,\"asShotAvailable\":" << (asShot?"true":"false")
      << ",\"wbMultipliers\":[" << gains[0]/minimum << ',' << gains[1]/minimum << ',' << gains[2]/minimum
      << "],\"previewFallback\":false,\"warnings\":[]}" << std::endl;
    return 0;
  } catch (const std::exception &e) {
    std::cerr << e.what() << std::endl; return 1;
  } catch (...) { std::cerr << "RAW_DEVELOP: native decoder failure" << std::endl; return 1; }
}
