package render

/*
#cgo darwin,arm64 CFLAGS: -I/opt/homebrew/include
#cgo darwin,arm64 LDFLAGS: -L/opt/homebrew/lib
#cgo LDFLAGS: -lvpx -lopus
#include <vpx/vpx_decoder.h>
#include <vpx/vp8dx.h>
#include <opus/opus.h>
#include <stdlib.h>
#include <string.h>
static vpx_codec_ctx_t *openVP8(void){
 vpx_codec_ctx_t *state=calloc(1,sizeof(*state));
 if(state && vpx_codec_dec_init(state,vpx_codec_vp8_dx(),NULL,0)){free(state);return NULL;}
 return state;
}
static vpx_image_t *decode(vpx_codec_ctx_t *state, unsigned char *data, int size){
 vpx_codec_iter_t it=NULL;
 if(vpx_codec_decode(state,data,size,NULL,0)) return NULL;
 return vpx_codec_get_frame(state,&it);
}
static void copyPixels(vpx_image_t *image, unsigned char *dest){
 for(int plane=0;plane<3;plane++){
  int w=(image->d_w&~1)>>(plane!=0),h=(image->d_h&~1)>>(plane!=0);
  for(int y=0;y<h;y++){memcpy(dest,image->planes[plane]+y*image->stride[plane],w);dest+=w;}
 }
}
*/
import "C"
import (
	"context"
	"time"
	"unsafe"

	"github.com/pion/rtp/codecs"
	"github.com/pion/webrtc/v4"
	"github.com/pion/webrtc/v4/pkg/media/samplebuilder"
)

func decodeVideo(ctx context.Context, t *webrtc.TrackRemote, s *source) {
	state := C.openVP8()
	if state == nil {
		return
	}
	defer C.free(unsafe.Pointer(state))
	defer C.vpx_codec_destroy(state)
	builder := samplebuilder.New(80, &codecs.VP8Packet{}, 90000, samplebuilder.WithMaxTimeDelay(200*time.Millisecond))
	for ctx.Err() == nil {
		packet, _, err := t.ReadRTP()
		if err != nil {
			return
		}
		builder.Push(packet)
		for sample := builder.Pop(); sample != nil; sample = builder.Pop() {
			data := sample.Data
			if len(data) == 0 {
				continue
			}
			img := C.decode(state, (*C.uchar)(&data[0]), C.int(len(data)))
			if img == nil || img.fmt != C.VPX_IMG_FMT_I420 {
				continue
			}
			w, h := int(img.d_w)&^1, int(img.d_h)&^1
			if w <= 0 || w > 3840 || h <= 0 || h > 2160 || (w|h)%2 != 0 {
				continue
			}
			f := &frame{make([]byte, w*h*3/2), w, h}
			C.copyPixels(img, (*C.uchar)(&f.pixels[0]))
			s.mu.Lock()
			if s.videoTrack == t {
				s.picture = f
				s.lastFrame = time.Now()
			}
			s.mu.Unlock()
		}
	}
}

func audio(ctx context.Context, t *webrtc.TrackRemote, s *source) {
	dec := C.opus_decoder_create(48000, 1, nil)
	if dec == nil {
		return
	}
	defer C.opus_decoder_destroy(dec)
	var pcm [5760]int16
	for ctx.Err() == nil {
		packet, _, err := t.ReadRTP()
		if err != nil {
			return
		}
		if len(packet.Payload) == 0 {
			continue
		}
		n := int(C.opus_decode(dec, (*C.uchar)(&packet.Payload[0]), C.int(len(packet.Payload)), (*C.opus_int16)(&pcm[0]), C.int(len(pcm)), 0))
		if n <= 0 {
			continue
		}
		s.mu.Lock()
		if s.audioTrack == t {
			s.samples = append(s.samples, pcm[:n]...)
			if len(s.samples) > samples*3 {
				s.samples = s.samples[len(s.samples)-samples*2:]
			}
			s.lastAudio = time.Now()
		}
		s.mu.Unlock()
	}
}
