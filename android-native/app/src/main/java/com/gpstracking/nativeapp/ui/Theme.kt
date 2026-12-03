package com.gpstracking.nativeapp.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.gpstracking.nativeapp.data.ThemeMode

/**
 * The web dashboard's palette: sky-blue accent on slate. Every Material 3
 * role is set, including the surface-container tones that cards, the bottom
 * bar, sheets, menus and chips use: left unset they fall back to Material's
 * baseline lavender, which clashed with the slate palette.
 */
private val Light = lightColorScheme(
    primary = Color(0xFF0369A1),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE0F0F9),
    onPrimaryContainer = Color(0xFF0C4A6E),
    inversePrimary = Color(0xFF7DD3FC),
    secondary = Color(0xFF475569),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFDCEBF5),
    onSecondaryContainer = Color(0xFF0C3A57),
    tertiary = Color(0xFF047857),
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFD1FAE5),
    onTertiaryContainer = Color(0xFF064E3B),
    background = Color(0xFFF4F6FA),
    onBackground = Color(0xFF16202E),
    surface = Color.White,
    onSurface = Color(0xFF16202E),
    surfaceVariant = Color(0xFFEEF2F7),
    onSurfaceVariant = Color(0xFF55647A),
    surfaceTint = Color(0xFF0369A1),
    inverseSurface = Color(0xFF1E293B),
    inverseOnSurface = Color(0xFFF1F5F9),
    outline = Color(0xFFC3CDDB),
    outlineVariant = Color(0xFFDFE5EE),
    error = Color(0xFFDC2626),
    onError = Color.White,
    errorContainer = Color(0xFFFEE2E2),
    onErrorContainer = Color(0xFF991B1B),
    scrim = Color(0xFF0F172A),
    surfaceBright = Color.White,
    surfaceDim = Color(0xFFE2E8F0),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFF8FAFC),
    surfaceContainer = Color(0xFFF4F6FA),
    surfaceContainerHigh = Color(0xFFEEF2F7),
    surfaceContainerHighest = Color(0xFFE7ECF3),
)

private val Dark = darkColorScheme(
    primary = Color(0xFF38BDF8),
    onPrimary = Color(0xFF082F49),
    primaryContainer = Color(0xFF0C4A6E),
    onPrimaryContainer = Color(0xFFE0F2FE),
    inversePrimary = Color(0xFF0369A1),
    secondary = Color(0xFF93A4B8),
    onSecondary = Color(0xFF0B1017),
    secondaryContainer = Color(0xFF16344A),
    onSecondaryContainer = Color(0xFFD7EEFB),
    tertiary = Color(0xFF34D399),
    onTertiary = Color(0xFF022C22),
    tertiaryContainer = Color(0xFF064E3B),
    onTertiaryContainer = Color(0xFFD1FAE5),
    background = Color(0xFF0B1017),
    onBackground = Color(0xFFE6EDF5),
    surface = Color(0xFF121A24),
    onSurface = Color(0xFFE6EDF5),
    surfaceVariant = Color(0xFF1A2431),
    onSurfaceVariant = Color(0xFF93A4B8),
    surfaceTint = Color(0xFF38BDF8),
    inverseSurface = Color(0xFFE6EDF5),
    inverseOnSurface = Color(0xFF121A24),
    outline = Color(0xFF2D3F57),
    outlineVariant = Color(0xFF223044),
    error = Color(0xFFF87171),
    onError = Color(0xFF450A0A),
    errorContainer = Color(0xFF5B1717),
    onErrorContainer = Color(0xFFFECACA),
    scrim = Color.Black,
    surfaceBright = Color(0xFF1E2A3A),
    surfaceDim = Color(0xFF0B1017),
    surfaceContainerLowest = Color(0xFF080C12),
    surfaceContainerLow = Color(0xFF0F1620),
    surfaceContainer = Color(0xFF121A24),
    surfaceContainerHigh = Color(0xFF17212D),
    surfaceContainerHighest = Color(0xFF1D2836),
)

/** Corners as on the web (10px cards, 6px small controls), a little rounder for touch. */
private val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(12.dp),
    large = RoundedCornerShape(16.dp),
    extraLarge = RoundedCornerShape(24.dp),
)

/**
 * Material's type scale with a clearer hierarchy: headings semibold with
 * slightly tighter tracking, body text at a comfortable line height, labels
 * medium so numbers and chips read at a glance.
 */
private val AppTypography = Typography().let { t ->
    Typography(
        displayLarge = t.displayLarge.copy(fontWeight = FontWeight.SemiBold),
        displayMedium = t.displayMedium.copy(fontWeight = FontWeight.SemiBold),
        displaySmall = t.displaySmall.copy(fontWeight = FontWeight.SemiBold),
        headlineLarge = t.headlineLarge.copy(fontWeight = FontWeight.SemiBold, letterSpacing = (-0.25).sp),
        headlineMedium = t.headlineMedium.copy(fontWeight = FontWeight.SemiBold, letterSpacing = (-0.2).sp),
        headlineSmall = t.headlineSmall.copy(fontWeight = FontWeight.SemiBold, letterSpacing = (-0.1).sp),
        titleLarge = t.titleLarge.copy(fontWeight = FontWeight.SemiBold, letterSpacing = (-0.1).sp),
        titleMedium = t.titleMedium.copy(fontWeight = FontWeight.SemiBold, letterSpacing = 0.sp),
        titleSmall = t.titleSmall.copy(fontWeight = FontWeight.SemiBold, letterSpacing = 0.sp),
        bodyLarge = t.bodyLarge.copy(lineHeight = 24.sp, letterSpacing = 0.15.sp),
        bodyMedium = t.bodyMedium.copy(lineHeight = 20.sp, letterSpacing = 0.1.sp),
        bodySmall = t.bodySmall.copy(lineHeight = 16.sp, letterSpacing = 0.2.sp),
        labelLarge = t.labelLarge.copy(fontWeight = FontWeight.SemiBold),
        labelMedium = t.labelMedium.copy(fontWeight = FontWeight.Medium),
        labelSmall = t.labelSmall.copy(fontWeight = FontWeight.Medium, letterSpacing = 0.3.sp),
    )
}
/** Status colours, as on the web: green live, amber idle, grey offline. */
object StatusColors {
    val live = Color(0xFF16A34A)
    val idle = Color(0xFFD97706)
    val stale = Color(0xFF64748B)
    val offline = Color(0xFF94A3B8)
}

/**
 * Coloured text that stays readable in both themes: the deeper shade on the
 * light theme, a lighter one on the dark (each at least 4.5:1 on its surface).
 * For text only; status dots and bars keep [StatusColors].
 */
object Tones {
    val warning: Color @Composable get() = if (LocalDarkTheme.current) Color(0xFFFBBF24) else Color(0xFFB45309)
    val danger: Color @Composable get() = if (LocalDarkTheme.current) Color(0xFFF87171) else Color(0xFFDC2626)
    val success: Color @Composable get() = if (LocalDarkTheme.current) Color(0xFF34D399) else Color(0xFF047857)
}

/** Whether the app is showing its dark theme -- the user's choice, or the phone's. */
val LocalDarkTheme = staticCompositionLocalOf { false }

@Composable
fun GpsTheme(mode: ThemeMode = ThemeMode.SYSTEM, content: @Composable () -> Unit) {
    val dark = when (mode) {
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
    }
    CompositionLocalProvider(LocalDarkTheme provides dark) {
        MaterialTheme(
            colorScheme = if (dark) Dark else Light,
            typography = AppTypography,
            shapes = AppShapes,
            content = content,
        )
    }
}
