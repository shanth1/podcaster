package render

import (
	"math"

	"github.com/shanth1/podcaster/station/internal/scenes"
)

const width, height, fps = 1280, 720, 25

type frame struct {
	pixels []byte
	w, h   int
}

func paint(out []byte, scene scenes.Scene, input []*frame, n int) {
	for plane := 0; plane < 3; plane++ {
		scale := 1
		if plane > 0 {
			scale = 2
		}
		stride := width / scale
		count := stride * (height / scale)
		dst := out[:count]
		out = out[count:]
		fill(dst, [3]byte{25, 134, 124}[plane])
		for _, p := range scene.Panels {
			var src *frame
			if p.Source >= 0 && p.Source < len(input) {
				src = input[p.Source]
			}
			x, y, w, h := p.X/scale, p.Y/scale, p.Width/scale, p.Height/scale
			var tex []byte
			sw, sh := 0, 0
			if src != nil {
				sw, sh = src.w/scale, src.h/scale
				start := 0
				if plane != 0 {
					start = src.w*src.h + (plane-1)*sw*sh
				}
				tex = src.pixels[start : start+sw*sh]
			}
			if p.Cube {
				cube(dst, stride, x, y, w, h, tex, sw, sh, float64(n)/fps, plane)
			} else if src != nil {
				rect(dst, stride, x, y, w, h, tex, sw, sh)
			} else {
				for row := 0; row < h; row++ {
					from := (row+y)*stride + x
					fill(dst[from:from+w], [3]byte{38, 137, 119}[plane])
					// A breathing signal when the participant has no camera.
					radius := float64(min(w, h)) * (0.045 + 0.009*math.Sin(float64(n)/9))
					if dx := radius*radius - math.Pow(float64(row-h/2), 2); dx > 0 {
						r := int(math.Sqrt(dx))
						fill(dst[from+w/2-r:from+w/2+r], [3]byte{172, 130, 83}[plane])
					}
				}
			}
		}
	}
}

func fill(buf []byte, v byte) {
	if len(buf) == 0 {
		return
	}
	buf[0] = v
	for n := 1; n < len(buf); n *= 2 {
		copy(buf[n:], buf[:n])
	}
}

func rect(dst []byte, stride, x, y, w, h int, src []byte, sw, sh int) {
	var xs [width]int
	ratio := min(float64(sw)/float64(w), float64(sh)/float64(h))
	for i := 0; i < w; i++ {
		xs[i] = int((float64(i)+0.5-float64(w)/2)*ratio + float64(sw)/2)
	}
	for j := 0; j < h; j++ {
		sy := int((float64(j)+0.5-float64(h)/2)*ratio + float64(sh)/2)
		row := src[sy*sw:][:sw]
		target := dst[(y+j)*stride+x:][:w]
		for i := range target {
			target[i] = row[xs[i]]
		}
	}
}

// Cast camera rays into a rotating unit cube. The last entry plane is the visible face.
func cube(dst []byte, stride, x, y, w, h int, tex []byte, sw, sh int, t float64, plane int) {
	sin, cos := math.Sincos(0.48 + t*0.32)
	pitch, tilt := math.Sincos(0.28)
	ox, oy, oz := 5*tilt*sin, 5*pitch, 5*tilt*cos
	focal := float64(min(w, h)) * 1.22
	sx, sz := math.Copysign(1, ox), math.Copysign(1, oz)
	for row := 0; row < h; row++ {
		v := (float64(h)/2 - float64(row) - 0.5) / focal
		dy, dz := v*tilt-pitch, -tilt-v*pitch
		for col := 0; col < w; col++ {
			u := (float64(col) + 0.5 - float64(w)/2) / focal
			dx, d := u*cos+dz*sin, dz*cos-u*sin
			tx, ty, tz := 0., 0., 0.
			if math.Abs(ox) > 1 {
				if dx*ox >= 0 {
					continue
				}
				tx = (sx - ox) / dx
			}
			if dy >= 0 {
				continue
			}
			ty = (1 - oy) / dy
			if math.Abs(oz) > 1 {
				if d*oz >= 0 {
					continue
				}
				tz = (sz - oz) / d
			}
			distance := max(tx, ty, tz)
			a, b, c := ox+dx*distance, oy+dy*distance, oz+d*distance
			if math.Abs(a) > 1.000001 || math.Abs(b) > 1.000001 || math.Abs(c) > 1.000001 {
				continue
			}
			s, r := a*sz, b
			if distance == tx {
				s = -c * sx
			} else if distance == ty {
				s = a
				r = -c
			}
			pixel := [3]byte{115, 136, 91}[plane]
			if max(math.Abs(s), math.Abs(r)) > 0.978 {
				pixel = [3]byte{213, 124, 91}[plane]
			} else if tex != nil {
				side := float64(min(sw, sh))
				pixel = tex[int((float64(sh)-r*side)*0.5)*sw+int((float64(sw)+s*side)*0.5)]
				if plane == 0 && distance != tz {
					pixel -= pixel / 6
				}
			}
			dst[(row+y)*stride+x+col] = pixel
		}
	}
}
