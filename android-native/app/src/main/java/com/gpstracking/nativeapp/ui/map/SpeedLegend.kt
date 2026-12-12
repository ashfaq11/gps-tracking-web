package com.gpstracking.nativeapp.ui.map

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.gpstracking.core.SpeedBands
import com.gpstracking.nativeapp.ui.tr

/** The speed-coloured route's key: a small strip laid over a map corner, as on the web. */
@Composable
fun SpeedLegend(limitKmh: Int?, modifier: Modifier = Modifier) {
    Row(
        modifier.background(MaterialTheme.colorScheme.surface, RoundedCornerShape(8.dp)).padding(horizontal = 8.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(tr("map.speedLegend", "km/h"), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold)
        SpeedBands.legend(limitKmh).forEach { (band, label) ->
            Box(Modifier.padding(start = 4.dp).size(width = 12.dp, height = 4.dp).background(Color(SpeedBands.COLORS[band]), RoundedCornerShape(2.dp)))
            Text(label, style = MaterialTheme.typography.labelSmall)
        }
    }
}
