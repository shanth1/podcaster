package simulator

import (
	"bytes"
	"fmt"
	"math"

	"github.com/shanth1/podcaster/station/media/scenes"
)

// Render a deterministic test signal without a codec, camera or external assets.
func render(scene scenes.Scene, frame int) []byte {
	var svg bytes.Buffer
	fmt.Fprintf(&svg, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450">
 <rect width="800" height="450" fill="#101519"/>
 <g fill="%s">`, scene.Color)
	for i := 1; i <= 105; i++ {
		fmt.Fprintf(&svg, `<circle cx="%d" cy="%d" r=".95" opacity=".55"/>`, (i*461)%799, (i*i*7)%281)
	}
	fmt.Fprintf(&svg, `<circle cx="405" cy="199" r="98"/></g><g stroke="%s" stroke-width="1.3" fill="#101519">`, scene.Color)
	for row := 0; row < 22; row++ {
		svg.WriteString(`<path d="M0 460`)
		for x := 0; x <= 800; x += 8 {
			u := float64(x) / 79
			t := float64(frame)*.09 + float64(row)*.16
			y := 248 + row*10 + int(34*math.Sin(u+t)+12*math.Sin(u*2.6-t)+6*math.Cos(u*4+t))
			fmt.Fprintf(&svg, "L%d %d", x, y)
		}
		svg.WriteString(`L800 460Z"/>`)
	}
	fmt.Fprintf(&svg, `</g><rect x="2" y="2" width="796" height="446" stroke="%s" stroke-width="4" fill="none"/></svg>`, scene.Color)
	return svg.Bytes()
}
