package com.gpstracking.nativeapp.ui

import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import java.io.ByteArrayOutputStream

/**
 * A report as a PDF, drawn on the phone with Android's own PdfDocument -- no library,
 * no request to the server beyond the CSV the report already exports.
 */

/** The rows of a CSV file the API wrote (quoted fields, a leading byte-order mark). */
internal fun csvRows(bytes: ByteArray): List<List<String>> {
    val text = String(bytes, Charsets.UTF_8).removePrefix("﻿")
    val rows = mutableListOf<List<String>>()
    var row = mutableListOf<String>()
    val cell = StringBuilder()
    var quoted = false
    var i = 0
    while (i < text.length) {
        val c = text[i]
        when {
            quoted && c == '"' && text.getOrNull(i + 1) == '"' -> { cell.append('"'); i++ }
            c == '"' -> quoted = !quoted
            !quoted && c == ',' -> { row.add(cell.toString()); cell.clear() }
            !quoted && (c == '\n' || c == '\r') -> {
                if (c == '\r' && text.getOrNull(i + 1) == '\n') i++
                row.add(cell.toString()); cell.clear()
                rows.add(row); row = mutableListOf()
            }
            else -> cell.append(c)
        }
        i++
    }
    if (cell.isNotEmpty() || row.isNotEmpty()) { row.add(cell.toString()); rows.add(row) }
    return rows
}

/** "top_speed_kmh" -> "Top speed kmh". */
internal fun prettyHeader(name: String): String = name.replace('_', ' ').replaceFirstChar { it.uppercase() }

/**
 * A landscape A4 table: `title` and `subtitle` on top, `header` repeated on every page,
 * one line per row. A cell that does not fit its column is cut short with an ellipsis.
 */
internal fun buildPdf(title: String, subtitle: String, header: List<String>, rows: List<List<String>>): ByteArray {
    val pageW = 842
    val pageH = 595
    val margin = 36f
    val rowH = 18f
    val columns = header.size.coerceAtLeast(1)
    val colW = (pageW - 2 * margin) / columns
    val titlePaint = Paint().apply { textSize = 16f; typeface = Typeface.DEFAULT_BOLD; isAntiAlias = true }
    val subPaint = Paint().apply { textSize = 10f; color = 0xFF64748B.toInt(); isAntiAlias = true }
    val headPaint = Paint().apply { textSize = 9f; typeface = Typeface.DEFAULT_BOLD; isAntiAlias = true }
    val cellPaint = Paint().apply { textSize = 9f; isAntiAlias = true }
    val rulePaint = Paint().apply { color = 0xFFCBD5E1.toInt(); strokeWidth = 0.5f }

    fun fit(text: String, paint: Paint): String {
        val max = colW - 6f
        if (paint.measureText(text) <= max) return text
        val count = paint.breakText(text, true, max - paint.measureText("…"), null)
        return text.take(count) + "…"
    }

    val document = PdfDocument()
    var pageNumber = 0
    var page: PdfDocument.Page? = null
    var y = 0f

    fun newPage() {
        page?.let { document.finishPage(it) }
        pageNumber++
        page = document.startPage(PdfDocument.PageInfo.Builder(pageW, pageH, pageNumber).create())
        val canvas = page!!.canvas
        y = margin
        if (pageNumber == 1) {
            canvas.drawText(title, margin, y + 14f, titlePaint)
            y += 30f
            canvas.drawText(subtitle, margin, y, subPaint)
            y += 18f
        }
        header.forEachIndexed { i, h -> canvas.drawText(fit(prettyHeader(h), headPaint), margin + i * colW + 3f, y + 10f, headPaint) }
        y += rowH
        canvas.drawLine(margin, y - 4f, pageW - margin, y - 4f, rulePaint)
    }

    newPage()
    rows.forEach { row ->
        if (y + rowH > pageH - margin) newPage()
        val canvas = page!!.canvas
        row.take(columns).forEachIndexed { i, cell -> canvas.drawText(fit(cell, cellPaint), margin + i * colW + 3f, y + 10f, cellPaint) }
        y += rowH
    }
    page?.let { document.finishPage(it) }
    val out = ByteArrayOutputStream()
    document.writeTo(out)
    document.close()
    return out.toByteArray()
}
