# WXperia Liquid Glass Vue

Planet Craft uses the official published @wxperia/liquid-glass-vue 1.0.9,
https://github.com/wxperia/liquid-glass-vue and
https://liquid-glass-vue.netlify.app/. The npm package manifest declares MIT.
The distribution npm archive does not include a separate LICENSE file.
Its exact archive is pinned by frontend/package-lock.json (integrity:
sha512-uCGz2GIxhjMY6OshbYUmu+mNKhwiaLb5tdeeM7fdCXhrSrIqxPAirvZ15BtGfTi0yYKmodU6ssBIdjLg0PUhag==).

The Vue project acknowledges the original https://github.com/rdev/liquid-glass-react
by Max Rovensky. Their original MIT license is reproduced in
liquid-glass-react.LICENSE.txt. Planet Craft uses the published Vue GlassFilter
component and its original bundled displacement maps, independently of native
Windows Acrylic. A local adapter fits the published map to the control bounds
and selects the channels encoded by each texture: R/G for the prominent PNG
(blue is zero), R/B for the standard JPEG. Foreground UI is not filtered.
