package com.gpstracking.nativeapp.di

import android.content.Context
import com.gpstracking.core.ApiClient
import com.gpstracking.nativeapp.App
import com.gpstracking.nativeapp.data.FleetRepository
import com.gpstracking.nativeapp.data.Session
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Qualifier

/** The client that keeps a long-lived connection (alerts, live socket). */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class Background

/**
 * Hands the singletons [App] builds in onCreate to Hilt, so view models and repositories
 * get them by constructor injection while services and receivers keep using [App] directly.
 * Every provider runs lazily, after App.onCreate, so the lateinit fields are set.
 */
@Module
@InstallIn(SingletonComponent::class)
object AppModule {
    @Provides
    fun app(@ApplicationContext context: Context): App = context as App

    @Provides
    fun api(app: App): ApiClient = app.api

    @Provides
    @Background
    fun backgroundApi(app: App): ApiClient = app.backgroundApi

    @Provides
    fun fleet(app: App): FleetRepository = app.fleet

    @Provides
    fun session(app: App): Session = app.session
}
