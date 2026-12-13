import SwiftUI
import CoreLocation

/// Speed-coloured history tracks, as the web (speed-bands.ts) and Android (SpeedBands.kt) draw them:
/// blue under 80 km/h, light red 80-100, full red above 100 -- or above the vehicle's overspeed
/// limit when it is known. Consecutive edges in the same band are one run.
enum SpeedBands {
    /// blue, light red, full red -- band 0, 1, 2.
    static let colors: [Color] = [
        Color(red: 0x1A / 255, green: 0x73 / 255, blue: 0xE8 / 255),
        Color(red: 0xF2 / 255, green: 0x8B / 255, blue: 0x82 / 255),
        Color(red: 0xD9 / 255, green: 0x30 / 255, blue: 0x25 / 255),
    ]
    /// The route's thin dark outline, so it reads on light maps and satellite.
    static let outline = Color(red: 0x0F / 255, green: 0x17 / 255, blue: 0x2A / 255).opacity(0.6)
    static let startGreen = Color(red: 0x34 / 255, green: 0xA8 / 255, blue: 0x53 / 255)
    static let endRed = Color(red: 0xEA / 255, green: 0x43 / 255, blue: 0x35 / 255)
    /// Light red from the first, full red above the second.
    private static let limits = (80, 100)

    static func band(_ kmh: Double, limitKmh: Int? = nil) -> Int {
        let redAbove = Double((limitKmh ?? 0) > 0 ? limitKmh! : limits.1)
        if kmh > redAbove { return 2 }
        return kmh >= Double(limits.0) ? 1 : 0
    }

    /// Legend rows: band and its range in km/h; a low limit drops the light-red band it empties.
    struct LegendRow: Identifiable {
        let band: Int
        let label: String
        var id: Int { band }
    }

    static func legend(limitKmh: Int? = nil) -> [LegendRow] {
        let red = (limitKmh ?? 0) > 0 ? limitKmh! : limits.1
        var rows = [LegendRow(band: 0, label: "< \(min(limits.0, red))")]
        if red > limits.0 { rows.append(LegendRow(band: 1, label: "\(limits.0)–\(red)")) }
        rows.append(LegendRow(band: 2, label: "> \(red)"))
        return rows
    }

    struct Run: Identifiable {
        let id: Int
        let coordinates: [CLLocationCoordinate2D]
        let band: Int
    }

    /// The track as coloured runs. An edge takes the mean of its two ends' known speeds; an edge
    /// with neither known keeps the band before it. Runs share their boundary point.
    static func runs(_ fixes: [Fix], limitKmh: Int? = nil) -> [Run] {
        guard fixes.count >= 2 else { return [] }
        func coord(_ f: Fix) -> CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: f.latitude, longitude: f.longitude) }
        var result: [Run] = []
        var current: [CLLocationCoordinate2D] = [coord(fixes[0])]
        var currentBand = 0
        var haveBand = false
        for i in 1..<fixes.count {
            let known = [fixes[i - 1].speedKmh, fixes[i].speedKmh].compactMap { $0 }
            var edgeBand = haveBand ? currentBand : 0
            if !known.isEmpty {
                edgeBand = band(Double(known.reduce(0, +)) / Double(known.count), limitKmh: limitKmh)
            }
            if haveBand && edgeBand != currentBand {
                result.append(Run(id: result.count, coordinates: current, band: currentBand))
                current = [coord(fixes[i - 1])]
            }
            currentBand = edgeBand
            haveBand = true
            current.append(coord(fixes[i]))
        }
        result.append(Run(id: result.count, coordinates: current, band: currentBand))
        return result
    }
}

/// The speed-coloured route's key, laid over a map corner.
struct SpeedLegendView: View {
    var limitKmh: Int? = nil

    var body: some View {
        HStack(spacing: 8) {
            Text("km/h").fontWeight(.semibold)
            ForEach(SpeedBands.legend(limitKmh: limitKmh)) { row in
                HStack(spacing: 4) {
                    RoundedRectangle(cornerRadius: 2).fill(SpeedBands.colors[row.band]).frame(width: 12, height: 4)
                    Text(row.label)
                }
            }
        }
        .font(.caption2)
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8))
        .padding(8)
    }
}
